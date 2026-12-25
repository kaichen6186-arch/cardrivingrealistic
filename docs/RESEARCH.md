# How to make a really realistic driving game

What the big-budget games do, and how each idea is used in this browser game.

## 1. What makes Forza Horizon 6 look real

| What FH6 does | Source | What this game does |
|---|---|---|
| Ray-traced global illumination for indirect light and occlusion | [Forza.net](https://forza.net/news/forza-horizon-6-pc-experience) | Image-based light from real captured skies, plus a baked sun and sky visibility map for the whole world, plus screen-space ambient occlusion |
| Ray-traced reflections on PC. **Consoles use cube maps and screen-space reflections** | [Digital Foundry](https://www.digitalfoundry.net/reviews/forza-horizon-6-pc-ray-tracing-looks-great-a-hint-of-the-project-helix-port-to-come) | The console method: a live cube map around your car, and screen-space reflections on wet road and water |
| Layered car paint, refractive lamps | [Wikipedia](https://en.wikipedia.org/wiki/Forza_Horizon_6) | Metallic base, flakes and a clear coat on a detailed car model with a real interior |
| Japan: mountain passes, coast, countryside, city | [TechPowerUp](https://www.techpowerup.com/review/forza-horizon-6-performance-benchmark/) | A Japanese-style mountain pass and coast loop with a town |
| Dynamic weather, seasons, blossom trees | [Wikipedia](https://en.wikipedia.org/wiki/Forza_Horizon_6) | Several lighting set-ups, wet weather, blossom trees |

The biggest lesson: **realism comes from light and scanned surfaces, more than from polygon count.**
Flat grey "programmer" textures and a painted sky are what make browser games look like browser games.

### Rules that follow from it
1. **Photograph-based everything.** Scanned ground, rock, asphalt, bark and foliage. Real HDR skies.
2. **One sun, correctly much brighter than the sky.** Then a filmic tone curve and automatic exposure.
3. **Contact and occlusion.** Nothing may look like it is floating: shadow cascades, ambient occlusion, darker forests.
4. **Break up repetition.** Height-blended ground layers and large-scale colour variation, since tiling is the classic giveaway ([80.lv on terrain shaders](https://80.lv/articles/using-next-gen-terrain-engines-for-games-production-009snw)).
5. **Air has depth.** Haze that picks up sky and sun colour.
6. **The camera is a camera.** Motion blur, bloom, slight shake, a field of view that opens with speed.

## 2. What makes driving feel real

| Part | Real behaviour | Source | In the game |
|---|---|---|---|
| Tyre curve | Grip rises to a peak at a small slip, then *falls* | [Magic Formula notes](https://github.com/bhubbard/tlab-vehicle-physics-rs) | `F = D·sin(C·atan(B·x − E·(B·x − atan(B·x))))` |
| Combined slip | Braking uses up cornering grip | [vehicle package](https://pkg.go.dev/go.digitalxero.dev/dxge/physics/vehicle) | Both slips are normalised by their peak and combined, so forces stay in a friction ellipse |
| Load sensitivity | A tyre carrying twice the load does not grip twice as much | same | μ falls as load rises, so weight transfer changes the balance |
| Weight transfer | Nose dives on braking, squats on power | [Marco Monster](https://docshare.tips/car-physics-for-games_58afe1fcb6d87fff768b5e5e.html) | Not scripted: tyre forces act at road level on a real rigid body |
| Suspension | Sports cars sit around 1.5–2.5 Hz with damping ratio near 0.5 | [GT7 engineering notes](https://www.gran-turismo.com/hk/gt7/apex/engineering_for_automotive/force_energy_vibration/07), [OptimumG](https://optimumg.com/wp-content/uploads/2021/10/racecar-2020_11.pdf) | Springs and dampers set from those numbers, plus anti-roll bars and bump stops |
| Drivetrain | Torque → clutch → gears → differential → wheels | Marco Monster | Torque curve, engine inertia, shift time, limited-slip differential, all-wheel drive |

The physics runs at a fixed 480 steps per second so it stays stable whatever the frame rate.

### FH6-inspired handling pass

The target is progressive, controllable cornering rather than simply more grip. [Forza Support's wheel-tuning guide](https://support.forza.net/hc/en-us/articles/51642814113427-Forza-Horizon-6-on-Wheel-Advanced-Wheel-Tuning) explains that Normal and Simulation steering differ in their yaw/control assists; it does not publish FH6 tire constants. [OpenEngineering's tire lesson](https://openengineering.ca/race-vehicle-dynamics/modules/m02-tires/l1-slip-angle.html) explains cornering stiffness as the initial lateral-force slope, the peak-slip region, and load sensitivity. The [FH6 platform guide](https://www.forzafire.com/guides/forza-horizon-6-platform-and-handling-tuning-guide) was used only as qualitative context for pressure, camber, anti-roll bars and aero balance.

In `src/car/physics.js`, the existing asphalt grip multipliers are retained, while the front and rear peak-slip targets are `0.140` and `0.155` radians (about `8.0°` and `8.9°`). The earlier front peak sharpens turn-in; the later rear peak makes the exit more progressive. The yaw target now uses actual speed-dependent downforce, and the full stability assist has stronger damping (`gain 16`, `cap 8`) to reduce high-speed step-steer overshoot without removing the passive Sport/Off damping. Combined slip, load transfer and the 480 Hz solver remain intact.

These are game-tuning values informed by vehicle dynamics, **not claimed FH6 internal constants**. The steering, stability and real-map lap regressions check the result rather than assuming that a larger grip number is always better.

## 3. Assets

| Asset | Licence |
|---|---|
| Ground, rock, asphalt, concrete, roof and facade scans: [ambientCG](https://ambientcg.com), [Poly Haven](https://polyhaven.com) | CC0 |
| HDR skies, scanned trees, rocks, plants, poles: Poly Haven | CC0 |
| Car: "Car Concept" by Eric Chadwick, © Darmstadt Graphics Group, [Khronos sample assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) | CC BY 4.0 |

## 4. Honest limits

Forza Horizon 6 was made by hundreds of people over years, streams a map from an SSD and uses ray-tracing
hardware. A web page cannot equal that. The target here is the best a single browser tab can do: the same *techniques*
as the console version, real scanned materials, and a proper driving model.

## 5. Rear-fascia design references

The Hayate rear was remodelled from production-car shapes rather than adding random blobs:

- [Ferrari's 296 GTB design notes](http://corporate.ferrari.com/en/296-gtb-defining-fun-drive) describe the full-width black screen, integrated spoiler and horizontal rear element; the Road & Track [design interview](https://www.roadandtrack.com/news/a36824518/2022-ferrari-296-gtb-design-interivew/) adds the vertical screen and flying-bridge context.
- [Huracán rear history and pictures](https://www.autoevolution.com/lamborghini/huracan/) show the meshed engine outlet, angular lights, quad exhausts and broad diffuser.
- [McLaren's 720S Spider](https://www.mclaren.com/cars/us_en/legacy/720s-spider) shows the dual exhaust, LED lights, active spoiler and aggressive diffuser.

The resulting `tools/hayate_tail.py` uses a tapered dark fascia, a slim full-width LED ribbon, a backed mesh outlet, four low exhaust tips and a finned carbon diffuser.
