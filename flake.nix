{
  description = "Faustus: Path of Exile 2 price checks on X11 (i3), with Waytrade's look and engine";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-25.11";
    # The daemon needs a newer Rust than the stable channel has.
    nixpkgs-unstable.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs = { self, nixpkgs, nixpkgs-unstable }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      unstable = nixpkgs-unstable.legacyPackages.${system};
    in {
      packages.${system} = rec {
        poe-waytrade-daemon = pkgs.callPackage ./nix/poe-waytrade-daemon.nix {
          rustPlatform = unstable.rustPlatform;
        };
        faustus = pkgs.callPackage ./nix/faustus.nix {
          inherit poe-waytrade-daemon;
          xprop = pkgs.xorg.xprop;
        };
        default = faustus;
      };
      apps.${system}.default = {
        type = "app";
        program = "${self.packages.${system}.faustus}/bin/faustus";
      };
    };
}
