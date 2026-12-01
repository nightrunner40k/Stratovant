<div align="center">

# ✈️ STRATOVANT 2

[![Animated 3D F-22 formation banner](banner.gif)](https://nightrunner40k.github.io/Stratovant/banner.html)

**A browser flight simulator built around the F-22 Raptor**

[🎮 Play in browser](https://nightrunner40k.github.io/Stratovant/) · [⬇️ Download](https://github.com/nightrunner40k/Stratovant/archive/refs/heads/main.zip) · [▶ Live banner](https://nightrunner40k.github.io/Stratovant/banner.html) · [Run it locally](#-run-it) · [Controls](#-controls) · [Credits](#-credits)

![WebGL2](https://img.shields.io/badge/renderer-WebGL2-9fd4ff) ![Status](https://img.shields.io/badge/status-prototype-ffb04a) ![Models](https://img.shields.io/badge/models-glb-a33a26)

</div>

---

## 🛩️ About

A browser flight simulator focused on the **F-22 Raptor** (plus the F-35), flown over a blank white floor with open sea to the west for the carrier group.

- 🌤️ **Volumetric clouds**, weather, shadows and bloom (WebGL2 renderer)
- 🎯 **Enemy Su-35s** with energy-based AI

## 🚀 Run it

**No install needed:** press **🎮 Play in browser** at the top, or download the project with **⬇️ Download** and follow the steps below.

Open the project through a web server, because browsers block loading 3D models from `file://`:

```bash
python3 -m http.server 8000
```

Then open **http://localhost:8000**.

### 🌐 GitHub Pages

Push this folder to a repository, then go to **Settings → Pages**, choose the branch and the root folder. The sim is then live at `https://<your-name>.github.io/<repo>/`.

## 🎮 Controls

Press **H** in the game for the full list.

| Input | Support |
| --- | --- |
| ⌨️ Mouse + keyboard | ✅ |
| 🎮 Gamepad | ✅ |
| 🕹️ HOTAS (e.g. Thrustmaster T.16000M) | ✅ |

Pick the control scheme in **Settings**.

## 📁 Files

| File | What it does |
| --- | --- |
| `index.html` | Page, menus, settings |
| `game.js` | Game logic, cockpit, HUD, AI, missions, audio |
| `flight.js` | Flight model |
| `render.js` | WebGL2 renderer |
| `*.glb` | 3D models |
| `banner.html` | Animated 3D F-22 formation banner |

## 🙏 Credits

3D models are by their respective authors (see the credits in the in-game menu), used under their licences (CC-BY / CC-BY-NC-SA).

> ⚠️ Keep the attributions if you publish the project. CC-BY-NC models must not be used commercially.

---

<div align="center">

Made with ❤️ by **nightrunner40k**

</div>
