# Zokko Cat 3D

A Japanese house cat with a brown tabby coat and one white front paw. Play in the browser or use the model and its animations in your own project.

**[Play in the browser](https://zokko-dev.github.io/zokko-cat-3d/)** · [Lightweight version](https://zokko-dev.github.io/zokko-cat-3d/?style=lite) · [日本語](README.ja.md)

[Support the project on Ko-fi](https://ko-fi.com/zokko)

![The cat in three styles: realistic, painted and light](docs/images/styles.jpg)

Python and Blender scripts generate the fur, textures, rig and animations for both Three.js and Unreal Engine 5.9.

[![A tabby and white cat from the front, a brown tabby tilting its head, and the tabby and white cat in profile](docs/images/faces.jpg)](https://zokko-dev.github.io/zokko-cat-3d/?style=real&view=face&dist=0.42&props=0&orbit=1)

| | |
|---|---|
| ![Walking and running](docs/images/walk.jpg) | ![Swatting with a paw](docs/images/swat.jpg) |
| ![Asleep, curled up](docs/images/sleep.jpg) | ![Loafing](docs/images/loaf.jpg) |

![Coiling up, leaping, catching a ledge and climbing onto it](docs/images/climb.jpg)

![Eating from a bowl, lapping water, covering in the litter box, rubbing a cheek on a post](docs/images/daily.jpg)

## Features

- Switch between individual strands of fur, a painted coat and a lightweight textured model. All three styles share a skeleton and animations.
- The cat adjusts its gait to its speed and plants its paws on slopes and stairs.
- Hold the jump key to leap higher. The cat catches ledges with its front paws and pulls itself up.
- On a long drop, the cat twists its shoulders and hips and lands on its front paws first. Press J to see it right itself from an upside-down start.
- Swat, wind up a slap or stand on two legs and box. Left alone, the cat grooms, kneads or curls up to sleep.
- In the browser, the cat finds its food and water, uses the litter box and rubs against a post.
- Choose from eight coats, including a long-haired one, or switch to a kitten in the browser.

## Try it in the browser

Use a browser with WebGPU for individual strands of fur. WebGL 2 draws fur in layers. Phones start in the lightweight style.

To run locally with Node.js 24, use the following commands.

```sh
git clone https://github.com/zokko-dev/zokko-cat-3d.git
cd zokko-cat-3d/web
npm ci
npm run dev        # http://127.0.0.1:5293/
```

| Key | Action |
|---|---|
| W A S D | Walk |
| Shift / Ctrl | Run / stalk |
| Space | Jump. Hold to jump higher |
| J | Start upside down, twist in midair and land on all fours |
| K | Go to the foot of the steps. Tap Space once per step to reach the top in five jumps |
| L | Go to the top platform. Wait for the box to push the cat off and watch it right itself |
| E / C / Z | Sit / loaf / sleep |
| H | Roll onto the back. Stroke the chest for a squint. Touch the belly or press H again for a swat. |
| F / G / R / T | Swat / groom / stretch / scratch |
| Hold F | Wind up one paw high, then let go to slap. Press again to keep slapping |
| 1 / 2 / 3 / 4 | Eat / drink / use the litter box / rub cheeks on the post |
| Q / X | Meow / hiss (no sound) |
| B | Switch style (realistic / painted / light) |
| V, drag, wheel | Camera |

On a phone, use the on-screen pad and buttons. The page is available in nine languages. Coats, body type, light and time of day are in the settings panel. The game-facing API is described in [web/README.md](web/README.md) (Japanese).

## Use it in Unreal Engine

You need Unreal Engine 5.9 on a Mac. It has not been tested on Windows.

1. Download `kijishiro-unreal.zip` from [Releases](https://github.com/zokko-dev/zokko-cat-3d/releases) and unzip it at the root of the repository.
2. Build and launch the sample.

   ```sh
   ue/Tools/kiji.sh build
   ue/Tools/kiji.sh play
   ```

To put the cat in your own project, copy `Content/Kijishiro` and the `KijishiroCat` class. Move with W A S D and Shift, press T to switch styles. See [ue/README.md](ue/README.md) (Japanese).

## Downloads

The browser assets are included in the repository. Download the other formats from [Releases](https://github.com/zokko-dev/zokko-cat-3d/releases). The Blender, FBX, Unreal and GLB downloads include 128 animations each.

Nine clips capture jumps and landings from the browser, including root motion. In `Jump_Righting_150`, the cat starts upside down 1.5 m above the ground. Use `Jump_Climb_175` for a 1.75 m cabinet with the edge 66 cm ahead of the cat. See the [jump setup table](docs/pipeline.md#web-版と同じジャンプを書き出す) for the other heights and distances.

| File | Contents |
|---|---|
| `kijishiro-blender.zip` | Blender 5.3 scene with the rig, controls, materials and fur |
| `kijishiro-fbx.zip` | Meshes with LODs and hair cards, animation files, Alembic groom and 4K textures |
| `kijishiro-unreal.zip` | Unreal Engine 5.9 assets |
| `kijishiro.glb` | A single file with the mesh, 97 bones, corrective shapes and fur baked into the textures |
| `kijishiro-build.zip` | Build data for the scripts |

## Repository layout

| Path | Contents |
|---|---|
| `web/` | Browser version (TypeScript, Three.js), with its assets in `web/public/cat` |
| `ue/` | Unreal Engine 5.9 project (C++) and import tools |
| `scripts/` | Scripts for the mesh, rig, coat, fur and animations |
| `qa/` | Checks for motion, mesh and rig, and scripts that render contact sheets |
| [`docs/pipeline.md`](docs/pipeline.md) | Build and verification instructions (Japanese) |

To rebuild the model, you need macOS, Blender 5.3, [uv](https://docs.astral.sh/uv/) and `kijishiro-build.zip` from Releases.

## Known limits

- Meows and hisses are animated without sound.
- The Unreal version does not play the jump animation yet, and high jumps and climbing only work in the browser. Other coats are browser-only too.
- In Unreal, white fur turns very dark in the shade under strong sunlight.
- Paws or the head can touch furniture when turning in tight spots.
- The browser version has only been checked in Chrome on a Mac. Safari, Firefox, Windows and phones are untested.

## License

[MIT](LICENSE), for both code and assets. You can use the cat in your own games and videos, including commercial ones.

Much of the code was written with Claude. Part of the model was based on AI-assisted source material. If a store asks about AI use, describe the asset as AI-assisted. The browser version uses [three.js](https://threejs.org/) (MIT).
