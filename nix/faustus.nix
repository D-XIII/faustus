# Faustus: the Python + GTK3 + WebKitGTK shell, its UI, and the tools it runs.
{ lib, stdenv, python3, gobject-introspection, wrapGAppsHook3, gtk3
, webkitgtk_4_1, glib-networking, xdotool, xclip, xprop, poe-waytrade-daemon }:

let
  py = python3.withPackages (ps: [ ps.pygobject3 ps.xlib ]);
in
stdenv.mkDerivation {
  pname = "faustus";
  version = "0.2";
  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [ ../pricecheck ../ui ];
  };
  nativeBuildInputs = [ gobject-introspection wrapGAppsHook3 ];
  buildInputs = [ gtk3 webkitgtk_4_1 glib-networking ];
  dontBuild = true;
  installPhase = ''
    mkdir -p $out/share/faustus $out/bin
    cp -r pricecheck ui $out/share/faustus/
    cat > $out/bin/faustus <<SH
    #!${stdenv.shell}
    export PYTHONPATH="$out/share/faustus\''${PYTHONPATH:+:\$PYTHONPATH}"
    export POE_PRICECHECK_DAEMON="\''${POE_PRICECHECK_DAEMON:-${lib.getExe poe-waytrade-daemon}}"
    exec ${py}/bin/python3 -m pricecheck "\$@"
    SH
    chmod +x $out/bin/faustus
    ln -s faustus $out/bin/poe-pricecheck
    install -Dm644 ui/icon/faustus-256.png $out/share/icons/hicolor/256x256/apps/faustus.png
  '';
  preFixup = ''
    gappsWrapperArgs+=(--prefix PATH : ${lib.makeBinPath [ xdotool xclip xprop ]})
  '';
  meta = {
    description = "Path of Exile 2 price checks on X11 (i3), with Waytrade's look and engine";
    homepage = "https://github.com/D-XIII/faustus";
    license = lib.licenses.gpl3Plus;
    platforms = lib.platforms.linux;
    mainProgram = "faustus";
  };
}
