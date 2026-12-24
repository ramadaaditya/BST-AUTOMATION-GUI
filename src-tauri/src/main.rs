#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use serde_json::{json, Value};
use std::{fs, io::{BufRead, BufReader, Write}, os::unix::process::CommandExt, path::PathBuf, process::{Command, Stdio}, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
struct Running(Mutex<Option<u32>>);

// Semua data ada di ~/BST-Automation (tanpa spasi, aman untuk venv).
fn home(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().home_dir().map_err(|e| e.to_string())?.join("BST-Automation"))
}
fn engine(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().resource_dir().map_err(|e| e.to_string())?.join("engine"))
}
// Aplikasi GUI macOS tidak mewarisi PATH terminal.
fn command(app: &AppHandle, program: &str) -> Result<Command, String> {
    let (root, h) = (home(app)?, app.path().home_dir().map_err(|e| e.to_string())?);
    let env = root.join("env");
    let path = format!("{}:{}:{}:/opt/homebrew/bin:/usr/local/bin:{}",
        env.join("venv/bin").display(), env.join("platform-tools/platform-tools").display(),
        h.join("Library/Android/sdk/platform-tools").display(), std::env::var("PATH").unwrap_or_default());
    let mut c = Command::new(program);
    c.env("PATH", path).env("BST_ENV", env).env("MODULE_DIR", root.join("modules"))
        .env("EXTRACTED_DIR", root.join("extracted"))
        .env("PYTHONUNBUFFERED", "1").env("PYTHONDONTWRITEBYTECODE", "1").stdin(Stdio::null());
    Ok(c)
}

#[tauri::command(async)]
fn bridge(app: AppHandle, args: Vec<String>) -> Result<Value, String> {
    let out = command(&app, "python3")?.arg(engine(&app)?.join("gui/bridge.py")).args(args)
        .output().map_err(|e| e.to_string())?;
    if !out.status.success() { return Err(String::from_utf8_lossy(&out.stderr).into()); }
    serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())
}

// Menjalankan script, stream output ke UI, simpan log. Return exit code.
fn stream(app: &AppHandle, running: &State<Running>, mut c: Command, log: PathBuf) -> Result<i32, String> {
    let mut guard = running.0.lock().unwrap();
    if guard.is_some() { return Err("Masih ada proses yang berjalan.".into()); }
    let mut child = c.stdout(Stdio::piped()).process_group(0).spawn().map_err(|e| e.to_string())?;
    *guard = Some(child.id());
    drop(guard);
    let mut file = fs::File::create(log).ok();
    let mut reader = BufReader::new(child.stdout.take().unwrap());
    let mut buf = Vec::new();
    while reader.read_until(b'\n', &mut buf).unwrap_or(0) > 0 {
        let line = String::from_utf8_lossy(&buf).trim_end().to_string();
        if let Some(f) = file.as_mut() { let _ = writeln!(f, "{line}"); }
        let _ = app.emit("log", line);
        buf.clear();
    }
    let status = child.wait();
    *running.0.lock().unwrap() = None;
    Ok(status.map_err(|e| e.to_string())?.code().unwrap_or(130))
}
// "exec 2>&1" menggabungkan stderr ke stream log.
fn script(app: &AppHandle, path: PathBuf) -> Result<Command, String> {
    let mut c = command(app, "bash")?;
    c.args(["-c", "exec bash \"$0\" 2>&1"]).arg(path);
    Ok(c)
}

#[tauri::command(async)]
fn setup(app: AppHandle, running: State<Running>) -> Result<i32, String> {
    let root = home(&app)?;
    for d in ["modules", "results", "extracted"] { fs::create_dir_all(root.join(d)).map_err(|e| e.to_string())?; }
    let c = script(&app, engine(&app)?.join("setup-env.sh"))?;
    stream(&app, &running, c, root.join("setup.log"))
}

#[tauri::command(async)]
fn run_case(app: AppHandle, running: State<Running>, case: u8, pkg: String, serial: String, manager: String, manager_pkg: String, stamp: String, apk: Option<String>) -> Result<i32, String> {
    let safe = |s: &str| !s.is_empty() && !s.starts_with('.') && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_');
    if !safe(&pkg) || !safe(&stamp) || ![1, 2, 3, 5, 7].contains(&case) { return Err("Input tidak valid.".into()); }
    let local_apk = match apk.filter(|p| !p.trim().is_empty()) {
        Some(p) => {
            if case != 5 { return Err("APK lokal hanya didukung untuk Case 5.".into()); }
            let path = fs::canonicalize(&p).map_err(|_| "File APK tidak ditemukan.".to_string())?;
            let ext = path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase());
            if !path.is_file() || ext.as_deref() != Some("apk") { return Err("Case 5 lokal hanya mendukung file .apk.".into()); }
            Some(path)
        }
        None => None,
    };
    let dir = home(&app)?.join("results").join(&pkg).join(format!("{stamp}_case{case}"));
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let manual = case <= 3 && (manager.starts_with("KernelSU") || manager == "APatch");
    let mut c = script(&app, engine(&app)?.join(if manual { "gui/manual-state.sh" } else { "run-scenarios.sh" }))?;
    c.env("SCENARIOS", case.to_string()).env("CASE_NAME", format!("case{case}")).env("TARGET_PKG", &pkg)
        .env("BST_SERIAL", &serial).env("DEV_SERIAL", &serial).env("DEV_NAME", &serial)
        .env("ROOT_MANAGER", &manager).env("RECORD", "1").env("RECORDINGS_DIR", &dir)
        .env("REBOOT", "1").env("REOPEN", "0").env("APK_SOURCE", if local_apk.is_some() { "manual" } else { "auto" })
        .env("DELETE_DEVICE_COPY", "0").env("ASSUME_YES", "1");
    if let Some(path) = &local_apk { c.env("APK", path); }
    if manager.starts_with("Magisk") || manager.starts_with("Kitsune") { c.env("MAGISK_PKG", &manager_pkg); }
    let meta = dir.join("session.json");
    let mut s = json!({"pkg": pkg, "case": case, "time": stamp, "device": serial, "manager": manager, "manual": manual, "status": "running", "verdict": "", "note": ""});
    let save = |s: &Value| fs::write(&meta, s.to_string()).map_err(|e| e.to_string());
    save(&s)?;
    let code = stream(&app, &running, c, dir.join("run.log"));
    s["status"] = json!(match code { Ok(0) => "completed", Ok(130) => "stopped", _ => "failed" });
    save(&s)?;
    code
}

// SIGINT ke process group agar trap cleanup engine tetap jalan.
#[tauri::command]
fn stop(running: State<Running>) {
    if let Some(pid) = *running.0.lock().unwrap() {
        let _ = Command::new("kill").args(["-INT", "--", &format!("-{pid}")]).status();
    }
}

#[tauri::command(async)]
fn sessions(app: AppHandle) -> Result<Vec<Value>, String> {
    let mut out = Vec::new();
    let dirs = |p: PathBuf| fs::read_dir(p).into_iter().flatten().flatten().map(|e| e.path());
    for pkg in dirs(home(&app)?.join("results")) {
        for run in dirs(pkg) {
            let Some(mut s) = fs::read(run.join("session.json")).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { continue };
            s["dir"] = json!(run);
            s["report"] = json!(dirs(run.clone()).map(|d| d.join("report.html")).find(|f| f.exists()));
            out.push(s);
        }
    }
    out.sort_by(|a, b| b["time"].as_str().cmp(&a["time"].as_str()));
    Ok(out)
}

fn inside_results(app: &AppHandle, p: &str) -> Result<PathBuf, String> {
    let p = fs::canonicalize(p).map_err(|e| e.to_string())?;
    let root = fs::canonicalize(home(app)?.join("results")).map_err(|e| e.to_string())?;
    if p.starts_with(root) { Ok(p) } else { Err("Path di luar folder hasil.".into()) }
}
#[tauri::command]
fn save_verdict(app: AppHandle, dir: String, verdict: String, note: String) -> Result<(), String> {
    let file = inside_results(&app, &dir)?.join("session.json");
    let mut s: Value = serde_json::from_slice(&fs::read(&file).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    s["verdict"] = json!(verdict);
    s["note"] = json!(note);
    fs::write(file, s.to_string()).map_err(|e| e.to_string())
}
#[tauri::command]
fn open_path(app: AppHandle, path: String) -> Result<(), String> {
    Command::new("open").arg(inside_results(&app, &path)?).status().map_err(|e| e.to_string())?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Running::default())
        .invoke_handler(tauri::generate_handler![bridge, setup, run_case, stop, sessions, save_verdict, open_path])
        .run(tauri::generate_context!())
        .expect("error while running BST Automation");
}
