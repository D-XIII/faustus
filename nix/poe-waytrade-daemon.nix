# Waytrade's price daemon (Rust), built from its source: poe.ninja prices,
# trade searches (through a headless Chrome or Chromium found on PATH), the
# unidentified uniques' art match, the wiki. Needs Rust >= 1.94 (nixos-unstable).
{ lib, fetchFromGitHub, rustPlatform }:

rustPlatform.buildRustPackage rec {
  pname = "poe-waytrade-daemon";
  version = "3.0.1";
  src = fetchFromGitHub {
    owner = "Maselkov";
    repo = "poe-waytrade";
    rev = "v${version}";
    hash = "sha256-e37F/tBkxdK4r6CEjlrecgskMgpHYud+vYNt5hsurew=";
  };
  sourceRoot = "${src.name}/daemon";
  cargoHash = "sha256-kihAi+mO2KKch2CxZKSOxSrFOeByTY+n1JdgJLQ8G74=";
  # A unique whose base the trade site doesn't know (one an ascendancy
  # transformed) found no listings: search its name with the site's base.
  patches = [ ../patches/poe-waytrade-unique-base.patch ];
  env.WAYTRADE_VERSION = version;
  # The OCR tests read screenshots with models we don't fetch.
  doCheck = false;
  meta = {
    description = "Price lookups for Path of Exile (Waytrade's daemon)";
    homepage = "https://github.com/Maselkov/poe-waytrade";
    license = lib.licenses.gpl3Plus;
    mainProgram = "poe-waytrade-daemon";
  };
}
