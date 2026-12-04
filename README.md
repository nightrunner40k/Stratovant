# STRATOVANT 2

[![Animated 3D F-22 formation banner](banner.gif)](https://nightrunner40k.github.io/Stratovant/banner.html)

**▶ [Play in browser](https://nightrunner40k.github.io/Stratovant/)** · [Live 3D banner](https://nightrunner40k.github.io/Stratovant/banner.html)

A browser flight simulator focused on the F-22 Raptor (plus the F-35 and the B-2 Spirit), flown over a blank white floor with a runway and open sea to the west for the carrier group. The F-22 and F-35 have working cockpits: live displays and a start panel you click through from cold and dark. In the menu you can play as the astronaut or a Bundeswehr operator (Flecktarn or Multitarn). On foot the operator carries an AR-15 with an EOTech XPS3 and G33 magnifier (1 to draw): aiming, reloads, high ready, leaning and an inspect animation, plus a steel target range beside the runway. Press U twice to eject: the canopy blows off, the seat rockets you clear, and you steer the parachute down and walk away. WebGL2 renderer with volumetric clouds, weather, shadows and bloom; enemy Su-35s with energy-based AI.

## Run it

Open it through a web server (browsers block loading the 3D models from `file://`):

```
python3 -m http.server 8000
```

then go to http://localhost:8000.

### GitHub Pages

Push this folder to a repository, then in the repository's **Settings → Pages** choose the branch and the root folder. The sim is then live at `https://<your-name>.github.io/<repo>/`.

## Controls

Press **H** in the game for the full list. Mouse + keyboard, gamepad and HOTAS (e.g. Thrustmaster T.16000M) are supported; pick the scheme in Settings.

## Files

- `index.html` – page, menus, settings
- `game.js` – game logic, cockpit, HUD, AI, missions, audio
- `flight.js` – flight model
- `render.js` – WebGL2 renderer
- `*.glb` – 3D models

## Credits

The rifle is built from “AR-15” by wafla (CC-BY-4.0), “EOTech XPS3-0 Holographic Sight [Ver.4.0]” by Andruxa-snajper (Sketchfab Standard licence) and “EOTech G33.STS” by raimeiyonke (CC-BY-4.0).

The playable operator is based on “Polish soldier” by buh (https://sketchfab.com/inobi_ll), CC-BY-4.0, re-posed and retextured for this project (Bundeswehr Flecktarn and Multitarn uniforms, German flags).

3D models are by their respective authors (see the credits in the in-game menu), used under their licences (CC-BY / CC-BY-NC-SA). Keep the attributions if you publish the project, and note that CC-BY-NC models must not be used commercially.
