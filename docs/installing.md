# Installing Lore

Lore is installed from a git clone. The installer builds the app inside that folder, downloads the PDF engine into it, and puts a `lore` command on your path that points at it. Nothing is copied anywhere else, so **the folder you clone into is where Lore lives**: choose it first, then run the installer there.

You need **Git** and **Node.js 22 or newer**. The installer checks both and says how to get what is missing.

## For yourself

No administrator rights are needed.

```sh
git clone <the lore repository> ~/lore
cd ~/lore
./install.sh            # Windows: .\install.ps1
```

The command goes in `~/.local/bin` (Windows: `%LOCALAPPDATA%\lore\bin`, which the installer adds to your own `PATH`). If `lore` is not found afterwards, the installer tells you which folder to add to your `PATH`. Your settings (themes, saved repos, the image folder) are in `~/.config/lore` (Windows: `%APPDATA%\lore`).

### From a release archive

Each release from 1.0.0 on has `lore-X.Y.Z.tar.gz` and `lore-X.Y.Z.zip` on the repository's **Releases** page, with a `SHA256SUMS` file to check them against. An archive is the same source as the tagged commit, plus `THIRD_PARTY_LICENSES.txt`. Unpack it where Lore should live and run the installer there, as above:

```sh
sha256sum --check --ignore-missing SHA256SUMS
tar -xzf lore-X.Y.Z.tar.gz -C ~ && mv ~/lore-X.Y.Z ~/lore
cd ~/lore && ./install.sh
```

Git is still needed (Lore reads the git state of your docs repos), but the folder is not a clone, so `lore update` cannot update it: see [Updating](#updating).

## In another folder, or for everyone

Clone into the folder you want, such as `/opt/lore`, and tell the installer where the command should go.

```sh
sudo git clone <the lore repository> /opt/lore
cd /opt/lore
sudo ./install.sh --bin-dir /usr/local/bin
```

`--bin-dir` (or the `LORE_BIN_DIR` environment variable) is any folder on people's `PATH`. Only linking into a folder like `/usr/local/bin` needs administrator rights; building in the clone needs write access to the clone. If `sudo` cannot find Node, run it as `sudo env "PATH=$PATH" ./install.sh ...`.

On Windows, from an administrator PowerShell, in a clone under `C:\Program Files\lore` or another shared folder:

```powershell
.\install.ps1 -AllUsers
```

That puts `lore.cmd` in `%ProgramFiles%\lore\bin` and on the machine `PATH`. `-BinDir <folder>` chooses another folder.

**A shared install is read-only for everyone using it.** Once built, Lore only reads its own folder: its code, `node_modules`, the PDF engine and `config/team.yaml` (the team's theme default, and the company name and logo on PDF covers). Each person's settings are in their own home folder, and Lore writes only there and in the docs repos they edit. So one administrator can build and update it, and everyone else just runs `lore`. This is tested on every change: an install in `/opt` that is made read-only, used by another user.

To build without any command, use `--no-link` (`-NoLink`) and start Lore as `node /path/to/lore/bin/lore.mjs`.

## Updating

```sh
lore update --check     # says whether there is anything new; changes nothing
lore update             # fetches, fast-forwards, and runs the installer again
```

`lore update` works on Lore's own folder only, never on a docs repo, and only when you run it. It refuses if the folder has local changes or is not a git clone. Options go on to the installer, so a copy linked somewhere else is linked there again: `lore update --bin-dir /usr/local/bin`. For a shared install, run it as the person who owns the folder (`sudo lore update`). To update by hand, `git pull` and run the installer again; it is safe to repeat.

An install from a release archive is updated by hand: unpack the new archive into a new folder, run its installer with the same options (it links the command to the new folder), then delete the old folder.

`lore --version` says which version you have.

## Removing

```sh
./uninstall.sh                  # removes the lore command that was linked
./uninstall.sh --purge          # and node_modules, dist and the PDF engine in the folder
./uninstall.sh --settings       # and your settings (~/.config/lore)
```

`.\uninstall.ps1` takes `-BinDir`, `-AllUsers`, `-Purge` and `-Settings`. A command that is not the link to this folder is left alone. Neither script deletes the clone itself or touches any docs repo; delete the folder yourself when you are done.

## Without a network

The installer needs the network twice: for the npm packages and for the PDF engine (a pinned build of Chromium's headless shell, about 100 MB). To install where a direct download is not possible:

- Set `LORE_ENGINE_MIRROR` to a host that mirrors the engine downloads (the installer passes it as the download base URL).
- Or build on a machine that has network access, and copy the whole folder, including `node_modules` and `.engine`, to the other machine, onto the same operating system and CPU type. Run `./install.sh --no-link` there if you want the command linked, or run `node bin/lore.mjs doctor` to check it.
- Behind a proxy, npm and the engine download follow the usual `HTTPS_PROXY` setting.

## When something is wrong

`lore doctor` checks the Node version, Git, that the app is built, that the PDF engine is installed and can print, the company logo on PDF covers, and the repos that are open, and says what to do about each. In a container, the PDF engine needs `LORE_NO_SANDBOX=1` (it will not run as root otherwise).

| Environment variable | Meaning |
|---|---|
| `LORE_BIN_DIR` | Where the installer links the `lore` command. |
| `LORE_ENGINE_MIRROR` | Where the installer downloads the PDF engine from. |
| `LORE_CONFIG_DIR` | Where your settings are kept, instead of `~/.config/lore`. |
| `LORE_TEAM_FILE` | A team defaults file to use instead of the one in the Lore folder. |
| `LORE_NO_SANDBOX` | Run the PDF engine without its sandbox (needed as root, in some containers). |
