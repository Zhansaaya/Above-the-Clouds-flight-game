<div align="center">

# ☁️ ABOVE THE CLOUDS

### An endless first-person flight above an ocean of volumetric clouds

*No destination. No enemies. No ending. Just the sky.*

[![Play in browser](https://img.shields.io/badge/▶_Play-in_your_browser-ffd9a0?style=for-the-badge)](https://zhansaaya.github.io/ABOVE-THE-CLOUDS/)

![WebGL2](https://img.shields.io/badge/WebGL2-990000?style=flat-square&logo=webgl&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES2020-f7df1e?style=flat-square&logo=javascript&logoColor=black)
![GLSL](https://img.shields.io/badge/GLSL-ES_3.0-5586a4?style=flat-square&logo=opengl&logoColor=white)
![Dependencies](https://img.shields.io/badge/dependencies-none-success?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)

<img src="screenshots/sunset.jpg" alt="Sunset above a sea of cumulus clouds" width="100%">

</div>

---

## ✨ About

**Above the Clouds** is a calm, cinematic flying experience that runs entirely in the browser. You have no body, no wings and no aircraft — the camera is your own eyes. Drift over endless cloud seas, dive into towering cumulus, watch the sun set and the Milky Way rise, and fly through rain, snow, thunderstorms and auroras.

Everything you see and hear is generated in real time: there are **no textures, models or audio files** in this repository. The sky is a single hand-written WebGL2 renderer, and the soundtrack is synthesised live with the Web Audio API. Every launch creates a new, never-before-seen sky.

## 🖼️ Gallery

<table>
  <tr>
    <td><img src="screenshots/midday.jpg" alt="Midday cumulus field"></td>
    <td><img src="screenshots/thunderstorm.jpg" alt="Thunderstorm with anvil clouds"></td>
  </tr>
  <tr>
    <td align="center"><sub>Midday · fair-weather cumulus</sub></td>
    <td align="center"><sub>Thunderstorm · cumulonimbus anvils</sub></td>
  </tr>
  <tr>
    <td><img src="screenshots/galaxy-night.jpg" alt="Milky Way over moonlit clouds"></td>
    <td><img src="screenshots/altocumulus.jpg" alt="Altocumulus and cirrus"></td>
  </tr>
  <tr>
    <td align="center"><sub>Galaxy Night · Milky Way over moonlit clouds</sub></td>
    <td align="center"><sub>Altocumulus and wind-combed cirrus</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="screenshots/rainbow.jpg" alt="A full-circle rainbow seen from above"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><sub>Seen from altitude, a rainbow becomes a full circle</sub></td>
  </tr>
</table>

## 🌤️ Features

### Clouds that are never the same twice
- **Individual clouds** — every cumulus is its own cell with a unique size, outline, stretch, rotation, vertical development and density.
- **Real cloud types** — cumulus, cumulonimbus with anvils, stratocumulus seas, stratus sheets, altocumulus patches and fibrous cirrus, each with its own shape and behaviour.
- **Natural cloudscapes** — large-scale "regimes" group clouds into scattered fields, dense seas reaching the horizon, cloud mountains with deep valleys and towering storm systems.
- **A new sky every launch** — a random seed reshapes the world each time (or reproduce one with `?seed=`).
- **Fly through them** — visibility fades into soft, glowing mist, sound becomes muffled, and you burst back out into the light.

### A living sky
- **Continuous day–night cycle** — dawn, morning, midday, golden hour, sunset, twilight and night, with sunlight coloured by its path through the atmosphere.
- **Night sky** — thousands of twinkling stars, real constellations, the Milky Way with dust lanes and nebulae, a phased Moon and shooting stars.
- **9 weather states** — Sunny, Overcast, Rain, Thunderstorm, Snow, Fog, Rainbow, Strong Wind and Aurora, all blending smoothly into one another.
- **Atmospheric events** — sunlight breaking through, distant storms, rainbows, meteor showers, the clouds parting to reveal the Milky Way, and updrafts that carry you into the sun.

### Flight & camera
- Weightless first-person flight with inertia, gentle banking and subtle floating.
- **Immersive**, **Cinematic** (autopilot with composed shots) and **Free Look** camera modes.
- **Photo Mode** — freeze the world, frame your shot, adjust FOV / exposure / roll and save a PNG.

### Sound
- Fully procedural audio: altitude- and speed-dependent wind, rain and droplets, thunder delayed by distance, snowstorm howl, muffling inside clouds and a generative ambient score that follows the time of day.

## 🎮 Controls

| Key | Action |
|:---|:---|
| <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> / arrows | Fly forward · left · back · right |
| <kbd>Mouse</kbd> (or click-drag) | Look around |
| <kbd>Space</kbd> / <kbd>Shift</kbd> | Rise / descend |
| <kbd>E</kbd> / <kbd>Q</kbd> | Boost / gentle mode |
| <kbd>Mouse wheel</kbd> | Cruise speed |
| <kbd>R</kbd> | Level out |
| <kbd>F</kbd> · <kbd>V</kbd> | Free look · cycle camera modes |
| <kbd>C</kbd> | Cinematic mode (hides the interface) |
| <kbd>P</kbd> · <kbd>Enter</kbd> | Photo mode · take a screenshot |
| <kbd>G</kbd> | Galaxy Night |
| <kbd>T</kbd> | Auto Sky (weather and time change on their own) |
| <kbd>L</kbd> | Free Flight (no speed or altitude limits) |
| <kbd>1</kbd> – <kbd>9</kbd> | Choose weather |
| <kbd>H</kbd> · <kbd>Tab</kbd> | Hide interface · settings |

## 🚀 Getting started

No installation, build step or server is needed.

```bash
git clone https://github.com/Zhansaaya/ABOVE-THE-CLOUDS.git
```

Then open `index.html` in an up-to-date **Chrome**, **Edge** or **Firefox**. Click the title screen to take off.

#### URL parameters

| Parameter | Example | Description |
|:---|:---|:---|
| `t` | `?t=18.1` | Start at a time of day (0–24) |
| `w` | `?w=thunderstorm` | Start with a weather state (`sunny`, `overcast`, `rain`, `thunderstorm`, `snow`, `fog`, `rainbow`, `wind`, `aurora`) |
| `q` | `?q=ultra` | Graphics preset (`low`, `high`, `ultra`) |
| `seed` | `?seed=0.42` | Recreate a specific sky |
| `galaxy` | `?galaxy=1` | Start in Galaxy Night |

## 🛠️ How it works

<details>
<summary><b>Rendering pipeline</b></summary>

<br>

1. **Cloud-formation map** — a 104 km map around the player, baked on the GPU, places every cloud as a hashed cell with its own parameters. It streams in strips as you fly, so the world never ends and never pops.
2. **Volumetric ray marching** — clouds are marched through 3D Perlin–Worley noise (baked into 3D textures at start-up) with adaptive steps: long strides through clear air, fine steps inside clouds.
3. **Lighting** — Beer–Lambert extinction, a multi-octave multiple-scattering approximation, a dual-lobe Henyey–Greenstein phase function for silver linings, and height-based ambient light for bright tops and dark bases.
4. **Temporal reconstruction** — each frame traces only a quarter of the cloud pixels; the rest is reprojected from previous frames with neighbourhood clamping.
5. **Sky composite** — atmosphere gradient, sun and Moon, stars, constellations, Milky Way, aurora, cirrus, rainbow and ocean in one full-resolution pass.
6. **Post-processing** — HDR bloom, crepuscular rays, ACES filmic tone mapping, time-of-day colour grading, vignette and film grain.

</details>

<details>
<summary><b>Graphics presets</b></summary>

<br>

| Preset | Clouds |
|:---|:---|
| **Low** | Simplified scattering, shorter detail range — for integrated GPUs |
| **High** | Full volumetric clouds with two scattering octaves |
| **Ultra** | Three scattering octaves, micro detail and sky occlusion |

*Adaptive resolution* automatically lowers cloud resolution (never the sky or interface) when the frame rate drops. If the game feels slow on a laptop, make sure the browser uses the dedicated GPU and that hardware acceleration is enabled (`chrome://gpu` → WebGL2: *Hardware accelerated*).

</details>

<details>
<summary><b>Project structure</b></summary>

<br>

```
ABOVE-THE-CLOUDS/
├── index.html
├── css/style.css
└── js/
    ├── core/      namespace & math, WebGL2 context
    ├── world/     noise textures, cloud-formation map, cloud shaders, world streaming
    ├── sky/       sky shaders, atmosphere, day–night, stars, galaxy, aurora
    ├── weather/   weather engine, rain, snow, storms
    ├── flight/    input, flight physics, first-person camera
    ├── events/    environmental events
    ├── audio/     procedural sound and music
    ├── render/    renderer and post-processing
    ├── ui/        HUD, settings, photo mode
    └── main.js    game loop
```

</details>

## 💻 Requirements

- A browser with **WebGL2** (Chrome, Edge, Firefox, Safari 15+)
- A dedicated or recent integrated GPU is recommended
- Keyboard and mouse

## 📄 License

Released under the [MIT License](LICENSE).

<div align="center">
<br>
<sub>Made with GLSL, light and a love of the sky ☁️</sub>
</div>
