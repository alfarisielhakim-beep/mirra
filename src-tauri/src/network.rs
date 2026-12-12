use crate::adb;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddrV4, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrPairingSession {
    pub service_name: String,
    pub password: String,
    pub qr_payload: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrPairingStatus {
    pub state: String, // "idle" | "listening" | "pairing" | "connected" | "error" | "timeout"
    pub message: String,
}

#[derive(Clone, Default)]
pub struct QrPairingManager {
    cancel_flag: Arc<std::sync::Mutex<Option<Arc<AtomicBool>>>>,
}

impl QrPairingManager {
    pub fn cancel(&self) {
        if let Some(flag) = self.cancel_flag.lock().unwrap().take() {
            flag.store(true, Ordering::Relaxed);
        }
    }

    pub fn start_session(
        &self,
        app: AppHandle,
        adb_path: String,
    ) -> Result<QrPairingSession, String> {
        self.cancel();

        let rand_hex = Uuid::new_v4().simple().to_string();
        let service_name = format!("ADB_WIFI_Mirra_{}", &rand_hex[..8]);
        let password = rand_hex[8..16].to_string();
        let qr_payload = format!("WIFI:T:ADB;S:{service_name};P:{password};;");

        let cancel = Arc::new(AtomicBool::new(false));
        *self.cancel_flag.lock().unwrap() = Some(cancel.clone());

        let session = QrPairingSession {
            service_name: service_name.clone(),
            password: password.clone(),
            qr_payload,
        };

        std::thread::spawn(move || {
            run_mdns_pairing_loop(app, adb_path, service_name, password, cancel);
        });

        Ok(session)
    }
}

fn emit_status(app: &AppHandle, state: &str, message: &str) {
    let _ = app.emit(
        "qr-pairing-status",
        QrPairingStatus {
            state: state.to_string(),
            message: message.to_string(),
        },
    );
}

fn build_mdns_ptr_query(service: &str) -> Vec<u8> {
    let mut pkt = vec![
        0x00, 0x00, // ID = 0
        0x00, 0x00, // Flags = standard query
        0x00, 0x01, // QDCOUNT = 1
        0x00, 0x00, // ANCOUNT = 0
        0x00, 0x00, // NSCOUNT = 0
        0x00, 0x00, // ARCOUNT = 0
    ];
    for label in service.trim_end_matches('.').split('.') {
        let bytes = label.as_bytes();
        pkt.push(bytes.len() as u8);
        pkt.extend_from_slice(bytes);
    }
    pkt.push(0x00); // root
    pkt.extend_from_slice(&[0x00, 0x0C]); // QTYPE = PTR (12)
    pkt.extend_from_slice(&[0x00, 0x01]); // QCLASS = IN (1)
    pkt
}

fn read_dns_name(buf: &[u8], mut offset: usize) -> Option<(String, usize)> {
    let mut labels = Vec::new();
    let mut jumped = false;
    let mut end_offset = offset;
    let mut hops = 0;

    while offset < buf.len() && hops < 16 {
        let len = buf[offset];
        if len == 0 {
            if !jumped {
                end_offset = offset + 1;
            }
            return Some((labels.join("."), end_offset));
        }
        if (len & 0xC0) == 0xC0 {
            if offset + 1 >= buf.len() {
                return None;
            }
            if !jumped {
                end_offset = offset + 2;
                jumped = true;
            }
            let ptr = (((len & 0x3F) as usize) << 8) | (buf[offset + 1] as usize);
            offset = ptr;
            hops += 1;
        } else {
            let l = len as usize;
            offset += 1;
            if offset + l > buf.len() {
                return None;
            }
            let label = String::from_utf8_lossy(&buf[offset..offset + l]).to_string();
            labels.push(label);
            offset += l;
        }
    }
    None
}

fn parse_mdns_records(
    buf: &[u8],
    srv_map: &mut HashMap<String, (String, u16)>,
    a_map: &mut HashMap<String, Ipv4Addr>,
) {
    if buf.len() < 12 {
        return;
    }
    let qdcount = u16::from_be_bytes([buf[4], buf[5]]) as usize;
    let ancount = u16::from_be_bytes([buf[6], buf[7]]) as usize;
    let nscount = u16::from_be_bytes([buf[8], buf[9]]) as usize;
    let arcount = u16::from_be_bytes([buf[10], buf[11]]) as usize;

    let mut offset = 12;
    for _ in 0..qdcount {
        let Some((_, next)) = read_dns_name(buf, offset) else {
            return;
        };
        offset = next + 4;
        if offset > buf.len() {
            return;
        }
    }

    let total_rr = ancount + nscount + arcount;
    for _ in 0..total_rr {
        let Some((name, after_name)) = read_dns_name(buf, offset) else {
            return;
        };
        if after_name + 10 > buf.len() {
            return;
        }
        let rtype = u16::from_be_bytes([buf[after_name], buf[after_name + 1]]);
        let rdlength = u16::from_be_bytes([buf[after_name + 8], buf[after_name + 9]]) as usize;
        let rdata = after_name + 10;
        if rdata + rdlength > buf.len() {
            return;
        }

        if rtype == 1 && rdlength == 4 {
            // A record
            let ip = Ipv4Addr::new(buf[rdata], buf[rdata + 1], buf[rdata + 2], buf[rdata + 3]);
            a_map.insert(name.to_lowercase(), ip);
        } else if rtype == 33 && rdlength >= 6 {
            // SRV record
            let port = u16::from_be_bytes([buf[rdata + 4], buf[rdata + 5]]);
            if let Some((target, _)) = read_dns_name(buf, rdata + 6) {
                srv_map.insert(name.to_lowercase(), (target.to_lowercase(), port));
            }
        }
        offset = rdata + rdlength;
    }
}

fn run_mdns_pairing_loop(
    app: AppHandle,
    adb_path: String,
    service_name: String,
    password: String,
    cancel: Arc<AtomicBool>,
) {
    emit_status(
        &app,
        "listening",
        "Waiting for phone to scan QR code via Wireless Debugging...",
    );

    let bind_addr = SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0);
    let Ok(socket) = UdpSocket::bind(bind_addr) else {
        emit_status(
            &app,
            "error",
            "Could not bind UDP socket for mDNS. Use Manual Pairing tab.",
        );
        return;
    };

    let _ = socket.set_read_timeout(Some(Duration::from_millis(500)));
    let _ = socket.join_multicast_v4(&Ipv4Addr::new(224, 0, 0, 251), &Ipv4Addr::UNSPECIFIED);

    let mdns_dest = SocketAddrV4::new(Ipv4Addr::new(224, 0, 0, 251), 5353);
    let pairing_query = build_mdns_ptr_query("_adb-tls-pairing._tcp.local.");
    let connect_query = build_mdns_ptr_query("_adb-tls-connect._tcp.local.");

    let start = Instant::now();
    let mut last_query = Instant::now() - Duration::from_secs(5);
    let mut srv_map: HashMap<String, (String, u16)> = HashMap::new();
    let mut a_map: HashMap<String, Ipv4Addr> = HashMap::new();
    let mut paired = false;
    let mut paired_ip: Option<Ipv4Addr> = None;
    let mut buf = [0u8; 4096];

    while !cancel.load(Ordering::Relaxed) {
        if start.elapsed() > Duration::from_secs(90) {
            emit_status(
                &app,
                "timeout",
                "QR session timed out. Click Regenerate QR to try again.",
            );
            return;
        }

        if last_query.elapsed() > Duration::from_millis(1500) {
            let _ = socket.send_to(&pairing_query, mdns_dest);
            if paired {
                let _ = socket.send_to(&connect_query, mdns_dest);
            }
            last_query = Instant::now();
        }

        if let Ok((len, _)) = socket.recv_from(&mut buf) {
            parse_mdns_records(&buf[..len], &mut srv_map, &mut a_map);

            if !paired {
                let expected_prefix = service_name.to_lowercase();
                let found = srv_map
                    .iter()
                    .find(|(k, _)| k.contains(&expected_prefix) && k.contains("_adb-tls-pairing"))
                    .map(|(_, v)| v.clone());

                if let Some((target_host, port)) = found {
                    if let Some(&ip) = a_map.get(&target_host) {
                        let addr = format!("{ip}:{port}");
                        emit_status(&app, "pairing", &format!("Pairing with {addr}..."));
                        match adb::pair_device(&adb_path, &addr, &password) {
                            Ok(_) => {
                                paired = true;
                                paired_ip = Some(ip);
                                emit_status(
                                    &app,
                                    "pairing",
                                    "Paired! Connecting to Wireless Debugging port...",
                                );
                                let _ = socket.send_to(&connect_query, mdns_dest);
                            }
                            Err(e) => {
                                emit_status(&app, "error", &format!("Pairing failed: {e}"));
                                return;
                            }
                        }
                    }
                }
            } else if let Some(target_ip) = paired_ip {
                let connect_match = srv_map
                    .iter()
                    .find(|(k, (host, _))| {
                        k.contains("_adb-tls-connect")
                            && a_map.get(host).copied() == Some(target_ip)
                    })
                    .map(|(_, (_, port))| *port);

                if let Some(port) = connect_match {
                    let addr = format!("{target_ip}:{port}");
                    match adb::connect_device(&adb_path, &addr) {
                        Ok(_) => {
                            emit_status(&app, "connected", &format!("Connected to {addr}!"));
                            return;
                        }
                        Err(e) => {
                            emit_status(&app, "error", &format!("Connect failed: {e}"));
                            return;
                        }
                    }
                }
            }
        }
    }
}
