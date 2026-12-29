# 第三方套件聲明

以下套件依其各自的授權，不受本專案 [LICENSE](LICENSE) 第 2 條限制。版本於 2026-12-29 依 lockfile 與實際檔案核對；更新套件時請一併更新這份清單。

*Third-party components below remain under their own licenses and are not subject to section 2 of the Project's LICENSE.*

## 隨程式散布的套件

| 套件 | 版本 | 授權 | 用在哪裡 | 是否修改 |
|---|---|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | 0.170.0 | MIT，© 2010-2024 three.js authors | 桌寵與 VS Code 擴充的 3D；網頁版從 jsDelivr 載入同一版本 | 未修改（與 npm 套件比對相同） |
| [ical.js](https://github.com/kewisch/ical.js) | 2.2.1 | MPL-2.0，Portions © Philipp Kewisch | 只有桌寵，讀取 iCal 行事曆 | 未修改（與 npm 套件比對相同） |
| [Electron](https://github.com/electron/electron) | 45.8.2 | MIT，© Electron contributors、© 2013-2020 GitHub Inc. | 只有桌寵的外殼 | 未修改 |

授權全文的位置：

- **three.js**：[packages/vendor/three/LICENSE](packages/vendor/three/LICENSE)，打包後在 `web/packages/vendor/three/LICENSE`。
- **ical.js**：套件內的 `LICENSE`，打包後與程式一起放在 `resources/app.asar`。原始碼可由 <https://github.com/kewisch/ical.js> 或 <https://registry.npmjs.org/ical.js/-/ical.js-2.2.1.tgz> 取得。MPL-2.0 全文：<https://mozilla.org/MPL/2.0/>。
- **Electron**：Windows 版在執行檔旁的 `LICENSE.electron.txt`。Electron 內含 Chromium、FFmpeg 等元件，它們的聲明在同一處的 `LICENSES.chromium.html`。

*ical.js is used unmodified under the Mozilla Public License 2.0. Its source code is available at the addresses above.*

## 只在開發與打包時使用

不直接包含在本專案的程式碼中；完整清單見各自的 `package-lock.json`。

| 套件 | 版本 | 授權 |
|---|---|---|
| electron-builder | 26.18.0 | MIT |
| @vscode/vsce | 4.1.1 | MIT；其相依套件 `@vscode/vsce-sign` 另有專屬條款 |

2026-12-29 檢查兩份 lockfile 的授權欄位，沒有發現 GPL、AGPL、SSPL 或未標示授權的套件。

## 待作者人工確認來源

- 圖示（`apps/desktop-pet/icons/`、`apps/desktop-pet/build/icon.png`、`apps/vscode-pet/media/icon.png`）與動圖（`docs/media/`）：專案內有產生它們的腳本，仍需作者確認沒有使用外部素材。
- `packages/vendor/three/addons/environments/RoomEnvironment.js`：隨 three.js 以 MIT 散布，檔頭註明參考 [google/model-viewer](https://github.com/google/model-viewer)。正式商用前請確認是否需要另外標示。
- Windows 安裝檔與免安裝檔由 electron-builder 以 NSIS 產生，其中 NSIS 元件的版本與聲明尚未核對。

專案沒有附帶字型或音效檔，畫面使用系統已安裝的字型。
