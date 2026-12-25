# Kumomi Pass

A realistic driving game that runs in the browser: four cars, eight paint patterns, five rivals, and a 10.6 km loop of coast, village, forest and mountain pass in Japan.

```
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm test           # lap/ghost, physics, steering stability, flat-mode and reprojection checks
```

It needs WebGL 2 and a dedicated or recent integrated GPU. The game picks a graphics level for the GPU, then lowers the render resolution if the frame rate drops. The Extreme level adds light bounce, contact shadows, light shafts, denser trees and grass, and supersampling, and is meant for strong desktop graphics cards.

| Key | Action |
| --- | --- |
| W / S or arrows | Accelerate, brake and reverse |
| A / D or arrows | Steer |
| Space | Handbrake |
| C | Camera: chase, far, driver, bonnet |
| B | Look back |
| M, then Q / E | Manual gears, down / up |
| L | Headlights |
| F3 | Show or hide the frame-rate counter (remembered) |
| P | Photo mode (freecam/drone, time of day, PNG capture) |
| R | Restart the free-drive lap / back to the road |
| Esc | Pause / leave photo mode |

Gamepads with a standard layout also work: triggers for pedals, left stick to steer, A for the handbrake.

### Photo and test modes

Choose **Photo mode** in the menu or press **P**. Freecam uses WASD, Q/E for height, mouse drag to look, the wheel to move, and Shift to boost. Drone mode orbits the car with A/D, W/S and the wheel. The time-of-day slider changes the lighting preset and sun angle; Rain can be toggled independently. **Save PNG** captures the current view.

Choose **Flat test plane** for a simple lit grid with flat physics and no town, terrain, trees or water. The same mode is available at `?flat=1` (for example, `?flat=1&q=high&sky=day`).

### Free drive and ghost

Free drive starts on the start/finish line. Throttle, brake or actual motion starts the lap timer; complete a forward circuit to finish it. **R** restarts at the line. Your fastest valid lap for each car is saved locally, and a cyan translucent ghost replays that recording on the next attempt. Use **Settings → Gameplay → Ghost car → Off** to hide it. Reverse or incomplete crossings restart the attempt instead of saving a bogus lap.

## How it works

- `src/car/physics.js`: rigid body at 480 Hz with ray-cast suspension, anti-roll bars, load-sensitive combined-slip tyres, turbo or naturally aspirated engines, clutch, all-wheel or rear-wheel drive with limited-slip differentials, aero, ABS, traction and stability control.
- `src/gfx/`: shared lighting (HDR sky light, soft sun shadows in three cascades, baked sun and sky visibility, height fog) and the frame graph (ambient occlusion, screen-space reflections, temporal anti-aliasing, motion blur, bloom, auto exposure, filmic grade).
- `src/world/`: eroded height-field terrain, road surface, forests, grass, water, village, bridge and rock shed.
- `src/audio.js`: engine, tyres, wind, rain and impacts, all synthesised.
- `tools/`: scripts that built the textures, skies, models and map from the source files, plus the visual tests.

Background reading is in [docs/RESEARCH.md](docs/RESEARCH.md). Third-party assets are listed in [docs/CREDITS.md](docs/CREDITS.md).
