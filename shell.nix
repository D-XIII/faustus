# Dev shell: nix-shell --run 'python3 -m pricecheck serve'
{ pkgs ? import <nixpkgs> {} }:
pkgs.mkShell {
  nativeBuildInputs = [ pkgs.gobject-introspection pkgs.wrapGAppsHook3 ];
  buildInputs = [
    (pkgs.python3.withPackages (ps: [ ps.pygobject3 ps.xlib ]))
    pkgs.gtk3 pkgs.webkitgtk_4_1 pkgs.glib-networking
    pkgs.xdotool pkgs.xclip pkgs.xorg.xprop
  ];
}
