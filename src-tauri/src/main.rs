// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--version" || a == "-v") {
        println!("Zeyt v{}", env!("CARGO_PKG_VERSION"));
        std::process::exit(0);
    }
    if args.iter().any(|a| a == "--help" || a == "-h") {
        println!("Zeyt v{}", env!("CARGO_PKG_VERSION"));
        println!("A fast, beautifully designed terminal for developers.\n");
        println!("Usage:");
        println!("  zeyt [OPTIONS] [PATH]\n");
        println!("Options:");
        println!("  -v, --version          Print version info and exit");
        println!("  -h, --help             Print this help info and exit");
        println!("  -w, --working-dir PATH Open with specified working directory");
        println!("  --profile PROFILE      Open with a specific profile/workspace\n");
        println!("Arguments:");
        println!("  [PATH]                 Open Zeyt with directory as workspace root");
        println!("                         Examples:");
        println!("                           zeyt .              (current directory)");
        println!("                           zeyt /home/user     (specific path)");
        println!("                           zeyt ~/projects     (home-relative path)\n");
        println!("Examples:");
        println!("  zeyt                   Open in current directory");
        println!("  zeyt .                 Same as above");
        println!("  zeyt /path/to/project  Open project directory");
        println!("  zeyt -w ~/dev          Open with ~/dev as working directory");
        std::process::exit(0);
    }

    zeyt_lib::run()
}
