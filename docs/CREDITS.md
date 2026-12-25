# Credits

- **Tenrai**: "Car Concept" by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), from the Khronos [glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept). Changed for this game: meshes merged, simplified and compressed, materials replaced, licence plate redrawn. The rear panel, light blade, exhausts, lip spoiler and diffuser fins are new geometry (`tools/concept_tail.py`).
- **Hayate**: "Wedge Supercar" by [vinish.dev](https://vinish.dev/free-3d-models/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), an original design with no real makes or logos. Changed for this game with `tools/prep_wedge.mjs`: transforms baked, turned to face the game's forward axis, wheels centred on their hubs, glass and red calipers split out, materials renamed to the game's material set, LOD copies added, and the physics wheelbase, track, tyre radii and body box set from the model. Source file: `public/assets/models/wedge-supercar.glb`.
- **Kaido and Kaido RS**: car model by tyrant monkey ([Blend Swap 3557](http://www.blendswap.com/blends/view/3557)), CC0, from [pbrt-v4-scenes](https://github.com/mmp/pbrt-v4-scenes) (`bmw-m6`). Maker's badges removed; the dashboard, steering wheel centre and RS track parts were modelled for this game (`tools/build_cars.py`).
- **Skies, rocks, plants and ground scans**: [Poly Haven](https://polyhaven.com), CC0.
- **Asphalt, concrete, bark, leaf, rock, gravel and facade scans**: [ambientCG](https://ambientcg.com), CC0.
- **Village facades and cherry blossom texture**: AI-generated images.
- **Typefaces**: Barlow and Barlow Condensed by Jeremy Tribby, SIL Open Font License 1.1.
- **Renderer**: [three.js](https://threejs.org), MIT.
