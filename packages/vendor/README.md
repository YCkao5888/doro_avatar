# 第三方檔案

`three/`：three.js **0.170.0**（MIT，授權見 `three/LICENSE`），取自 npm 套件 `three@0.170.0`，未修改。

| 這裡 | npm 套件內的位置 |
|---|---|
| `three/three.module.min.js` | `build/three.module.min.js` |
| `three/addons/environments/RoomEnvironment.js` | `examples/jsm/environments/RoomEnvironment.js` |
| `three/addons/controls/OrbitControls.js` | `examples/jsm/controls/OrbitControls.js` |

只有桌寵（`apps/desktop-pet`）與 VS Code 擴充（`apps/vscode-pet`）使用，讓 3D 離線可用；其他網頁仍從 CDN 載入。
版本要與各頁 import map 的版本一致，不可單獨升級。
