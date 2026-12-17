use crate::adb::{
    find_virtual_display_id, get_display_dimensions, hidden_command, run_adb_stdout,
};
use crate::models::{GameInputStatus, KeyBinding, KeyBindingKind, StickDirection};
use std::collections::{HashMap, HashSet};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::process::{Child, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use uuid::Uuid;

const SC_CONTROL_MSG_TYPE_INJECT_TOUCH_EVENT: u8 = 2;
const AMOTION_EVENT_ACTION_DOWN: u8 = 0;
const AMOTION_EVENT_ACTION_UP: u8 = 1;
const AMOTION_EVENT_ACTION_MOVE: u8 = 2;

const REMOTE_SERVER_PATH: &str = "/data/local/tmp/mirra-scrcpy-server.jar";
const SCRCPY_SERVER_VERSION: &str = "5.1";

#[derive(Clone, Default)]
pub struct GameInputManager {
    inner: Arc<Mutex<Option<ActiveGameInput>>>,
}

struct ActiveGameInput {
    status: GameInputStatus,
    adb_path: String,
    device_serial: String,
    local_port: u16,
    stop_flag: Arc<AtomicBool>,
    server_child: Option<Child>,
    #[cfg(target_os = "windows")]
    hook_thread_id: u32,
}

impl GameInputManager {
    pub fn status(&self) -> GameInputStatus {
        let guard = self.inner.lock().unwrap();
        match guard.as_ref() {
            Some(active) => active.status.clone(),
            None => GameInputStatus {
                active: false,
                device_serial: None,
                display_id: 0,
                width: 0,
                height: 0,
                binding_count: 0,
                error: None,
            },
        }
    }

    pub fn stop(&self) {
        let active = self.inner.lock().unwrap().take();
        if let Some(mut a) = active {
            a.stop_flag.store(true, Ordering::SeqCst);

            #[cfg(target_os = "windows")]
            if a.hook_thread_id != 0 {
                post_quit_to_thread(a.hook_thread_id);
            }

            if let Some(mut child) = a.server_child.take() {
                let _ = child.kill();
                let _ = child.wait();
            }

            let forward_spec = format!("tcp:{}", a.local_port);
            let _ = run_adb_stdout(
                &a.adb_path,
                &["-s", &a.device_serial, "forward", "--remove", &forward_spec],
            );
        }
    }

    pub fn start(
        &self,
        adb_path: &str,
        scrcpy_path: &str,
        device_serial: &str,
        vd_name: Option<&str>,
        target_scrcpy_pid: Option<u32>,
        bindings: Vec<KeyBinding>,
        is_mock: bool,
    ) -> Result<GameInputStatus, String> {
        self.stop();

        if bindings.is_empty() {
            return Err("Add at least one key binding before starting Game Key Mapper.".to_string());
        }

        if is_mock {
            let status = GameInputStatus {
                active: true,
                device_serial: Some(device_serial.to_string()),
                display_id: 0,
                width: 1280,
                height: 720,
                binding_count: bindings.len(),
                error: None,
            };
            *self.inner.lock().unwrap() = Some(ActiveGameInput {
                status: status.clone(),
                adb_path: adb_path.to_string(),
                device_serial: device_serial.to_string(),
                local_port: 0,
                stop_flag: Arc::new(AtomicBool::new(false)),
                server_child: None,
                #[cfg(target_os = "windows")]
                hook_thread_id: 0,
            });
            return Ok(status);
        }

        let server_jar = Path::new(scrcpy_path)
            .parent()
            .map(|p| p.join("scrcpy-server"))
            .filter(|p| p.exists())
            .ok_or_else(|| "Bundled scrcpy-server file not found next to scrcpy.exe.".to_string())?;

        // Push to a Mirra-specific path so scrcpy.exe cleanup does not delete our server.
        run_adb_stdout(
            adb_path,
            &[
                "-s",
                device_serial,
                "push",
                server_jar.to_string_lossy().as_ref(),
                REMOTE_SERVER_PATH,
            ],
        )?;

        // Resolve virtual display ID when targeting a DeX window.
        let display_id = if let Some(name) = vd_name {
            let mut found = None;
            for _ in 0..8 {
                if let Some(id) = find_virtual_display_id(adb_path, device_serial, name) {
                    found = Some(id);
                    break;
                }
                std::thread::sleep(Duration::from_millis(250));
            }
            found.unwrap_or(0)
        } else {
            0
        };

        let (base_w, base_h) = get_display_dimensions(adb_path, device_serial, display_id);

        // scid must be 8-char lowercase hex with high bit clear (signed int32 on server).
        let scid_num = (Uuid::new_v4().as_u128() as u32) & 0x7fff_ffff;
        let scid = format!("{scid_num:08x}");

        let local_port = pick_free_tcp_port()?;
        let forward_local = format!("tcp:{local_port}");
        let forward_remote = format!("localabstract:scrcpy_{scid}");
        run_adb_stdout(
            adb_path,
            &["-s", device_serial, "forward", &forward_local, &forward_remote],
        )?;

        let shell_cmd = format!(
            "CLASSPATH={REMOTE_SERVER_PATH} app_process / com.genymobile.scrcpy.Server {SCRCPY_SERVER_VERSION} scid={scid} video=false audio=false control=true tunnel_forward=true cleanup=false clipboard_autosync=false display_id={display_id}"
        );

        let mut server_child = hidden_command(adb_path)
            .args(["-s", device_serial, "shell", &shell_cmd])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Failed to start scrcpy control server: {e}"))?;

        let stream = match connect_control_socket(local_port) {
            Ok(s) => s,
            Err(e) => {
                let _ = server_child.kill();
                let _ = server_child.wait();
                let _ = run_adb_stdout(
                    adb_path,
                    &["-s", device_serial, "forward", "--remove", &forward_local],
                );
                return Err(e);
            }
        };

        let stop_flag = Arc::new(AtomicBool::new(false));
        let (tx, rx) = mpsc::channel::<KeyEventMsg>();

        let writer_stop = stop_flag.clone();
        let writer_bindings = bindings.clone();
        std::thread::spawn(move || {
            run_touch_dispatcher(
                stream,
                rx,
                writer_stop,
                writer_bindings,
                base_w,
                base_h,
                target_scrcpy_pid,
            );
        });

        #[cfg(target_os = "windows")]
        let hook_thread_id = {
            let bound_keys: HashSet<String> = bindings
                .iter()
                .map(|b| normalize_key_name(&b.key))
                .filter(|k| !k.is_empty())
                .collect();
            spawn_windows_keyboard_hook(
                tx,
                stop_flag.clone(),
                bound_keys,
                target_scrcpy_pid,
            )?
        };

        #[cfg(not(target_os = "windows"))]
        let _ = tx;

        let status = GameInputStatus {
            active: true,
            device_serial: Some(device_serial.to_string()),
            display_id,
            width: base_w,
            height: base_h,
            binding_count: bindings.len(),
            error: None,
        };

        *self.inner.lock().unwrap() = Some(ActiveGameInput {
            status: status.clone(),
            adb_path: adb_path.to_string(),
            device_serial: device_serial.to_string(),
            local_port,
            stop_flag,
            server_child: Some(server_child),
            #[cfg(target_os = "windows")]
            hook_thread_id,
        });

        Ok(status)
    }
}

#[derive(Debug, Clone)]
struct KeyEventMsg {
    key: String,
    pressed: bool,
}

fn pick_free_tcp_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Failed to allocate local port for game input: {e}"))?;
    listener
        .local_addr()
        .map(|a| a.port())
        .map_err(|e| format!("Failed to read allocated port: {e}"))
}

fn connect_control_socket(port: u16) -> Result<TcpStream, String> {
    let addr = format!("127.0.0.1:{port}");
    let mut last_err = String::from("Timed out waiting for scrcpy control server");
    for _ in 0..35 {
        match TcpStream::connect(&addr) {
            Ok(mut stream) => {
                let _ = stream.set_nodelay(true);
                let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
                let mut dummy = [0u8; 1];
                if stream.read_exact(&mut dummy).is_ok() {
                    let _ = stream.set_read_timeout(None);
                    return Ok(stream);
                }
                last_err = "Control server closed before handshake".to_string();
            }
            Err(e) => {
                last_err = e.to_string();
            }
        }
        std::thread::sleep(Duration::from_millis(120));
    }
    Err(format!("Could not connect to control server: {last_err}"))
}

pub fn encode_touch_event(
    action: u8,
    pointer_id: u64,
    x: i32,
    y: i32,
    width: u16,
    height: u16,
) -> [u8; 32] {
    let mut buf = [0u8; 32];
    let pressure: u16 = if action == AMOTION_EVENT_ACTION_UP {
        0
    } else {
        0xFFFF
    };
    buf[0] = SC_CONTROL_MSG_TYPE_INJECT_TOUCH_EVENT;
    buf[1] = action;
    buf[2..10].copy_from_slice(&pointer_id.to_be_bytes());
    buf[10..14].copy_from_slice(&x.to_be_bytes());
    buf[14..18].copy_from_slice(&y.to_be_bytes());
    buf[18..20].copy_from_slice(&width.to_be_bytes());
    buf[20..22].copy_from_slice(&height.to_be_bytes());
    buf[22..24].copy_from_slice(&pressure.to_be_bytes());
    // action_button (24..28) and buttons (28..32) stay 0.
    buf
}

/// Swap display width/height when the active scrcpy window orientation differs from display orientation.
pub fn orient_dimensions(
    disp_w: u32,
    disp_h: u32,
    win_size: Option<(i32, i32)>,
) -> (u16, u16) {
    let (mut w, mut h) = (disp_w.max(1), disp_h.max(1));
    if let Some((ww, wh)) = win_size {
        if ww > 0 && wh > 0 {
            let win_landscape = ww > wh;
            let disp_landscape = w > h;
            if win_landscape != disp_landscape {
                std::mem::swap(&mut w, &mut h);
            }
        }
    }
    (w.min(u16::MAX as u32) as u16, h.min(u16::MAX as u32) as u16)
}

/// Compute joystick target coordinates in pixel space with unit-vector normalization.
/// Opposite keys cancel cleanly to center; diagonals keep an exact 45-degree equal throw.
pub fn compute_stick_pixel_pos(
    center_norm_x: f64,
    center_norm_y: f64,
    radius_norm: f64,
    width: u16,
    height: u16,
    up: bool,
    down: bool,
    left: bool,
    right: bool,
) -> (i32, i32) {
    let wf = width.max(1) as f64;
    let hf = height.max(1) as f64;
    let cx = center_norm_x.clamp(0.0, 1.0) * wf;
    let cy = center_norm_y.clamp(0.0, 1.0) * hf;
    let r_px = radius_norm.clamp(0.02, 0.45) * wf.min(hf);

    let dx: f64 = (if right { 1.0 } else { 0.0 }) - (if left { 1.0 } else { 0.0 });
    let dy: f64 = (if down { 1.0 } else { 0.0 }) - (if up { 1.0 } else { 0.0 });

    let (px, py) = if dx == 0.0 && dy == 0.0 {
        (cx, cy)
    } else {
        let len = (dx * dx + dy * dy).sqrt();
        (cx + (dx / len) * r_px, cy + (dy / len) * r_px)
    };

    (
        px.round().clamp(0.0, (width.saturating_sub(1)) as f64) as i32,
        py.round().clamp(0.0, (height.saturating_sub(1)) as f64) as i32,
    )
}

struct StickGroupState {
    pointer_id: u64,
    center_x: f64,
    center_y: f64,
    radius: f64,
    up: bool,
    down: bool,
    left: bool,
    right: bool,
    is_down: bool,
    last_x: i32,
    last_y: i32,
}

fn run_touch_dispatcher(
    mut stream: TcpStream,
    rx: mpsc::Receiver<KeyEventMsg>,
    stop_flag: Arc<AtomicBool>,
    bindings: Vec<KeyBinding>,
    base_w: u32,
    base_h: u32,
    target_pid: Option<u32>,
) {
    let mut key_map: HashMap<String, (usize, KeyBinding)> = HashMap::new();
    let mut sticks: HashMap<String, StickGroupState> = HashMap::new();
    let mut next_stick_ptr: u64 = 0x1001;

    for (idx, b) in bindings.into_iter().enumerate() {
        let norm_key = normalize_key_name(&b.key);
        if norm_key.is_empty() {
            continue;
        }
        if b.kind == KeyBindingKind::Stick {
            let group_name = b.group.clone().unwrap_or_else(|| "move".to_string());
            sticks.entry(group_name).or_insert_with(|| {
                let ptr = next_stick_ptr;
                next_stick_ptr += 1;
                StickGroupState {
                    pointer_id: ptr,
                    center_x: b.x,
                    center_y: b.y,
                    radius: b.radius,
                    up: false,
                    down: false,
                    left: false,
                    right: false,
                    is_down: false,
                    last_x: 0,
                    last_y: 0,
                }
            });
        }
        key_map.insert(norm_key, (idx, b));
    }

    let mut held_buttons: HashSet<String> = HashSet::new();

    while !stop_flag.load(Ordering::Relaxed) {
        let Ok(msg) = rx.recv_timeout(Duration::from_millis(50)) else {
            continue;
        };

        let Some((idx, binding)) = key_map.get(&msg.key) else {
            continue;
        };

        let win_size = foreground_window_client_size(target_pid);
        let (w, h) = orient_dimensions(base_w, base_h, win_size);

        match binding.kind {
            KeyBindingKind::Stick => {
                let group_name = binding
                    .group
                    .clone()
                    .unwrap_or_else(|| "move".to_string());
                let Some(stick) = sticks.get_mut(&group_name) else {
                    continue;
                };
                match binding.direction {
                    Some(StickDirection::Up) => stick.up = msg.pressed,
                    Some(StickDirection::Down) => stick.down = msg.pressed,
                    Some(StickDirection::Left) => stick.left = msg.pressed,
                    Some(StickDirection::Right) => stick.right = msg.pressed,
                    None => continue,
                }

                let any_held = stick.up || stick.down || stick.left || stick.right;
                let (cx, cy) = compute_stick_pixel_pos(
                    stick.center_x,
                    stick.center_y,
                    stick.radius,
                    w,
                    h,
                    false,
                    false,
                    false,
                    false,
                );
                let (tx, ty) = compute_stick_pixel_pos(
                    stick.center_x,
                    stick.center_y,
                    stick.radius,
                    w,
                    h,
                    stick.up,
                    stick.down,
                    stick.left,
                    stick.right,
                );

                if any_held {
                    if !stick.is_down {
                        // Touch down at center first so games anchor the virtual joystick cleanly.
                        let down_pkt = encode_touch_event(
                            AMOTION_EVENT_ACTION_DOWN,
                            stick.pointer_id,
                            cx,
                            cy,
                            w,
                            h,
                        );
                        if stream.write_all(&down_pkt).is_err() {
                            break;
                        }
                        stick.is_down = true;
                    }
                    let move_pkt = encode_touch_event(
                        AMOTION_EVENT_ACTION_MOVE,
                        stick.pointer_id,
                        tx,
                        ty,
                        w,
                        h,
                    );
                    if stream.write_all(&move_pkt).is_err() {
                        break;
                    }
                    stick.last_x = tx;
                    stick.last_y = ty;
                } else if stick.is_down {
                    let up_pkt = encode_touch_event(
                        AMOTION_EVENT_ACTION_UP,
                        stick.pointer_id,
                        stick.last_x,
                        stick.last_y,
                        w,
                        h,
                    );
                    if stream.write_all(&up_pkt).is_err() {
                        break;
                    }
                    stick.is_down = false;
                }
            }
            KeyBindingKind::Hold => {
                let ptr_id = 0x1010 + (*idx as u64);
                let px = (binding.x.clamp(0.0, 1.0) * (w as f64)).round() as i32;
                let py = (binding.y.clamp(0.0, 1.0) * (h as f64)).round() as i32;
                if msg.pressed {
                    if held_buttons.insert(msg.key.clone()) {
                        let pkt = encode_touch_event(AMOTION_EVENT_ACTION_DOWN, ptr_id, px, py, w, h);
                        if stream.write_all(&pkt).is_err() {
                            break;
                        }
                    }
                } else if held_buttons.remove(&msg.key) {
                    let pkt = encode_touch_event(AMOTION_EVENT_ACTION_UP, ptr_id, px, py, w, h);
                    if stream.write_all(&pkt).is_err() {
                        break;
                    }
                }
            }
            KeyBindingKind::Tap => {
                let ptr_id = 0x1010 + (*idx as u64);
                let px = (binding.x.clamp(0.0, 1.0) * (w as f64)).round() as i32;
                let py = (binding.y.clamp(0.0, 1.0) * (h as f64)).round() as i32;
                if msg.pressed {
                    if held_buttons.insert(msg.key.clone()) {
                        let down = encode_touch_event(AMOTION_EVENT_ACTION_DOWN, ptr_id, px, py, w, h);
                        let up = encode_touch_event(AMOTION_EVENT_ACTION_UP, ptr_id, px, py, w, h);
                        if stream.write_all(&down).is_err() {
                            break;
                        }
                        std::thread::sleep(Duration::from_millis(24));
                        if stream.write_all(&up).is_err() {
                            break;
                        }
                    }
                } else {
                    held_buttons.remove(&msg.key);
                }
            }
        }
    }

    // Release any held pointers on shutdown so touches never get stuck.
    let (w, h) = orient_dimensions(base_w, base_h, None);
    for stick in sticks.values() {
        if stick.is_down {
            let up = encode_touch_event(
                AMOTION_EVENT_ACTION_UP,
                stick.pointer_id,
                stick.last_x,
                stick.last_y,
                w,
                h,
            );
            let _ = stream.write_all(&up);
        }
    }
}

pub fn normalize_key_name(key: &str) -> String {
    let k = key.trim().to_ascii_uppercase();
    match k.as_str() {
        " " | "SPACEBAR" => "SPACE".to_string(),
        "CONTROL" | "LCTRL" | "RCTRL" => "CTRL".to_string(),
        "LSHIFT" | "RSHIFT" => "SHIFT".to_string(),
        "ESCAPE" => "ESC".to_string(),
        "ARROWUP" => "UP".to_string(),
        "ARROWDOWN" => "DOWN".to_string(),
        "ARROWLEFT" => "LEFT".to_string(),
        "ARROWRIGHT" => "RIGHT".to_string(),
        other => other.to_string(),
    }
}

#[cfg(target_os = "windows")]
mod win_hook {
    use super::*;
    use std::ffi::c_void;
    use std::sync::OnceLock;

    const WH_KEYBOARD_LL: i32 = 13;
    const WM_KEYDOWN: usize = 0x0100;
    const WM_KEYUP: usize = 0x0101;
    const WM_SYSKEYDOWN: usize = 0x0104;
    const WM_SYSKEYUP: usize = 0x0105;
    const WM_QUIT: u32 = 0x0012;

    #[repr(C)]
    struct KbdLlHookStruct {
        vk_code: u32,
        scan_code: u32,
        flags: u32,
        time: u32,
        dw_extra_info: usize,
    }

    #[repr(C)]
    struct Msg {
        hwnd: isize,
        message: u32,
        w_param: usize,
        l_param: isize,
        time: u32,
        pt_x: i32,
        pt_y: i32,
    }

    #[repr(C)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    type HookProc = unsafe extern "system" fn(i32, usize, isize) -> isize;

    #[link(name = "user32")]
    extern "system" {
        fn SetWindowsHookExW(id_hook: i32, lpfn: HookProc, hmod: isize, thread_id: u32) -> isize;
        fn UnhookWindowsHookEx(hhk: isize) -> i32;
        fn CallNextHookEx(hhk: isize, code: i32, w_param: usize, l_param: isize) -> isize;
        fn GetMessageW(lp_msg: *mut Msg, hwnd: isize, min: u32, max: u32) -> i32;
        fn TranslateMessage(lp_msg: *const Msg) -> i32;
        fn DispatchMessageW(lp_msg: *const Msg) -> isize;
        fn PostThreadMessageW(id_thread: u32, msg: u32, w_param: usize, l_param: isize) -> i32;
        fn GetForegroundWindow() -> isize;
        fn GetWindowThreadProcessId(hwnd: isize, lpdw_process_id: *mut u32) -> u32;
        fn GetClientRect(hwnd: isize, lp_rect: *mut Rect) -> i32;
        fn GetWindowTextW(hwnd: isize, lp_string: *mut u16, n_max_count: i32) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThreadId() -> u32;
        fn GetModuleHandleW(lp_module_name: *const c_void) -> isize;
    }

    struct HookContext {
        tx: Sender<KeyEventMsg>,
        stop_flag: Arc<AtomicBool>,
        bound_keys: HashSet<String>,
        target_pid: Option<u32>,
    }

    static HOOK_CTX: OnceLock<Mutex<Option<HookContext>>> = OnceLock::new();

    fn ctx_slot() -> &'static Mutex<Option<HookContext>> {
        HOOK_CTX.get_or_init(|| Mutex::new(None))
    }

    fn is_scrcpy_foreground(target_pid: Option<u32>) -> bool {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd == 0 {
                return false;
            }
            if let Some(pid) = target_pid {
                let mut fg_pid: u32 = 0;
                GetWindowThreadProcessId(hwnd, &mut fg_pid);
                if fg_pid == pid {
                    return true;
                }
            }
            let mut buf = [0u16; 256];
            let len = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
            if len > 0 {
                let title = String::from_utf16_lossy(&buf[..len as usize]);
                if title.starts_with("Mirra - ") || title.contains("scrcpy") {
                    return true;
                }
            }
            false
        }
    }

    pub fn foreground_window_client_size(target_pid: Option<u32>) -> Option<(i32, i32)> {
        if !is_scrcpy_foreground(target_pid) {
            return None;
        }
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd == 0 {
                return None;
            }
            let mut rect = Rect {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            if GetClientRect(hwnd, &mut rect) != 0 {
                let w = rect.right - rect.left;
                let h = rect.bottom - rect.top;
                if w > 0 && h > 0 {
                    return Some((w, h));
                }
            }
            None
        }
    }

    fn vk_to_key_name(vk: u32) -> Option<String> {
        match vk {
            0x30..=0x39 => Some(((vk as u8) as char).to_string()),
            0x41..=0x5A => Some(((vk as u8) as char).to_string()),
            0x20 => Some("SPACE".to_string()),
            0x09 => Some("TAB".to_string()),
            0x1B => Some("ESC".to_string()),
            0x10 | 0xA0 | 0xA1 => Some("SHIFT".to_string()),
            0x11 | 0xA2 | 0xA3 => Some("CTRL".to_string()),
            0x26 => Some("UP".to_string()),
            0x28 => Some("DOWN".to_string()),
            0x25 => Some("LEFT".to_string()),
            0x27 => Some("RIGHT".to_string()),
            _ => None,
        }
    }

    unsafe extern "system" fn ll_keyboard_proc(code: i32, w_param: usize, l_param: isize) -> isize {
        if code >= 0 {
            let pressed = match w_param {
                WM_KEYDOWN | WM_SYSKEYDOWN => Some(true),
                WM_KEYUP | WM_SYSKEYUP => Some(false),
                _ => None,
            };

            if let Some(is_down) = pressed {
                let kb = &*(l_param as *const KbdLlHookStruct);
                if let Some(key_name) = vk_to_key_name(kb.vk_code) {
                    if let Ok(guard) = ctx_slot().try_lock() {
                        if let Some(ctx) = guard.as_ref() {
                            if !ctx.stop_flag.load(Ordering::Relaxed)
                                && ctx.bound_keys.contains(&key_name)
                                && is_scrcpy_foreground(ctx.target_pid)
                            {
                                let _ = ctx.tx.send(KeyEventMsg {
                                    key: key_name,
                                    pressed: is_down,
                                });
                                // Swallow mapped keys only while scrcpy window is focused.
                                return 1;
                            }
                        }
                    }
                }
            }
        }
        CallNextHookEx(0, code, w_param, l_param)
    }

    pub fn spawn_windows_keyboard_hook(
        tx: Sender<KeyEventMsg>,
        stop_flag: Arc<AtomicBool>,
        bound_keys: HashSet<String>,
        target_pid: Option<u32>,
    ) -> Result<u32, String> {
        *ctx_slot().lock().unwrap() = Some(HookContext {
            tx,
            stop_flag,
            bound_keys,
            target_pid,
        });

        let (ready_tx, ready_rx) = mpsc::channel::<Result<u32, String>>();
        std::thread::spawn(move || unsafe {
            let tid = GetCurrentThreadId();
            let hmod = GetModuleHandleW(std::ptr::null());
            let hook = SetWindowsHookExW(WH_KEYBOARD_LL, ll_keyboard_proc, hmod, 0);
            if hook == 0 {
                let _ = ready_tx.send(Err("Failed to install Windows keyboard hook".to_string()));
                return;
            }
            let _ = ready_tx.send(Ok(tid));

            let mut msg = Msg {
                hwnd: 0,
                message: 0,
                w_param: 0,
                l_param: 0,
                time: 0,
                pt_x: 0,
                pt_y: 0,
            };
            while GetMessageW(&mut msg, 0, 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            UnhookWindowsHookEx(hook);
            *ctx_slot().lock().unwrap() = None;
        });

        ready_rx
            .recv_timeout(Duration::from_secs(2))
            .map_err(|_| "Timed out starting keyboard hook thread".to_string())?
    }

    pub fn post_quit_to_thread(tid: u32) {
        unsafe {
            PostThreadMessageW(tid, WM_QUIT, 0, 0);
        }
    }
}

#[cfg(target_os = "windows")]
use win_hook::{foreground_window_client_size, post_quit_to_thread, spawn_windows_keyboard_hook};

#[cfg(not(target_os = "windows"))]
fn foreground_window_client_size(_target_pid: Option<u32>) -> Option<(i32, i32)> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::adb::parse_virtual_display_id;

    #[test]
    fn stick_diagonals_are_balanced() {
        let (cx, cy) = compute_stick_pixel_pos(0.2, 0.75, 0.16, 1600, 900, false, false, false, false);
        let (dx, dy) = compute_stick_pixel_pos(0.2, 0.75, 0.16, 1600, 900, true, false, false, true);
        let vx = (dx - cx) as f64;
        let vy = (dy - cy) as f64;
        let expected_r = 0.16 * 900.0;
        let actual_r = (vx * vx + vy * vy).sqrt();
        assert!((actual_r - expected_r).abs() <= 1.5, "diagonal throw mismatch: {actual_r} vs {expected_r}");
        assert!((vx.abs() - vy.abs()).abs() <= 1.5, "diagonal not 45 degrees: ({vx}, {vy})");
    }

    #[test]
    fn opposite_stick_keys_return_to_center() {
        let center = compute_stick_pixel_pos(0.2, 0.75, 0.16, 1600, 900, false, false, false, false);
        let opposite_v = compute_stick_pixel_pos(0.2, 0.75, 0.16, 1600, 900, true, true, false, false);
        let opposite_h = compute_stick_pixel_pos(0.2, 0.75, 0.16, 1600, 900, false, false, true, true);
        assert_eq!(opposite_v, center);
        assert_eq!(opposite_h, center);
    }

    #[test]
    fn stick_cardinal_directions_match_radius() {
        let (cx, cy) = compute_stick_pixel_pos(0.25, 0.5, 0.18, 1280, 720, false, false, false, false);
        let (rx, ry) = compute_stick_pixel_pos(0.25, 0.5, 0.18, 1280, 720, false, false, false, true);
        let expected = (0.18_f64 * 720.0).round() as i32;
        assert_eq!(ry, cy);
        assert!(((rx - cx) - expected).abs() <= 1);
    }

    #[test]
    fn touch_packet_encoding_is_32_bytes_big_endian() {
        let pkt = encode_touch_event(AMOTION_EVENT_ACTION_DOWN, 0x1001, 320, 675, 1600, 900);
        assert_eq!(pkt.len(), 32);
        assert_eq!(pkt[0], SC_CONTROL_MSG_TYPE_INJECT_TOUCH_EVENT);
        assert_eq!(pkt[1], AMOTION_EVENT_ACTION_DOWN);
        assert_eq!(u64::from_be_bytes(pkt[2..10].try_into().unwrap()), 0x1001);
        assert_eq!(i32::from_be_bytes(pkt[10..14].try_into().unwrap()), 320);
        assert_eq!(i32::from_be_bytes(pkt[14..18].try_into().unwrap()), 675);
        assert_eq!(u16::from_be_bytes(pkt[18..20].try_into().unwrap()), 1600);
        assert_eq!(u16::from_be_bytes(pkt[20..22].try_into().unwrap()), 900);
        assert_eq!(u16::from_be_bytes(pkt[22..24].try_into().unwrap()), 0xFFFF);
    }

    #[test]
    fn oriented_dimensions_swap_when_window_rotated() {
        assert_eq!(orient_dimensions(1080, 2400, Some((1280, 720))), (2400, 1080));
        assert_eq!(orient_dimensions(1600, 900, Some((1280, 720))), (1600, 900));
    }

    #[test]
    fn parse_virtual_display_id_from_dumpsys() {
        let sample = r#"
  DisplayDeviceInfo{"Built-in Screen": uniqueId="local:0"}
  mDisplayId=0
  mDisplayId=5
  DisplayDeviceInfo{"mirra-a1b2c3d4": uniqueId="virtual:com.genymobile.scrcpy,mirra-a1b2c3d4", 1600 x 900}
"#;
        assert_eq!(parse_virtual_display_id(sample, "mirra-a1b2c3d4"), Some(5));
    }
}
