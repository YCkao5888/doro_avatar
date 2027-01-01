# 網站小幫手

讓任何網站選用嘟嚕當作自己的小幫手入口：角色站在網站指定的位置，被點到時通知網站，並依網站的指示換表情、說短句。選單、問答、教學、權限與文字都由網站負責，角色不知道自己在哪個網站。

和 `apps/embed/pet-widget.js` 的差別：那是會自己走動、可以拖曳的寵物；小幫手平常固定在容器裡，只有網站請牠指路或開始餵食、丟球時才走動，自己不處理拖曳（網站可以移動容器，見「移動容器」）、不跟著滑鼠，平常也不會自己說話，也不讀取桌寵的造型。只有 2D。

> **先確認授權**：[LICENSE](../LICENSE) 不允許未經書面同意的商業使用、對外架設與提供第三人使用。技術上能放進去，不代表可以上線。

## 使用

```js
const mod = await import(entryUrl);            // 主站同源的 assistant-widget.js
if (mod.apiVersion !== 1) throw new Error('Unsupported avatar API');
const pet = await mod.mountAssistant({
  container,                                   // 專用的空白 div，要有寬和高
  onActivate: () => openHostMenu(),
  walk: true,                                  // 可以走動指引；不寫就固定在原位
  mark: true,                                  // 指引時在目標外圍畫框；不寫就不畫
  theme: 'dark',                               // 深色的說話框；不寫就是淺色
});
pet.setState('thinking');
pet.say('想問問題，還是看示範？');
pet.destroy();
```

| 介面（v1） | 說明 |
|---|---|
| `apiVersion` | 數字 `1` |
| `mountAssistant({ container, onActivate, walk, mark, theme })` | 角色畫好才 resolve。參數不對、缺檔或畫不出來會 reject，並清掉已經建立的東西 |
| `onActivate()` | 點擊、觸控、Enter、空白鍵各觸發一次；連點兩下、按住 Enter 都只算一次。按下到放開之間移動超過 5 px 算拖移，不觸發（0.14.0 起）。沒有參數 |
| `setState(狀態)` | `idle`、`thinking`、`success`、`error`、`guiding`；其他值當作 `idle`。會維持到下一次呼叫，做完請設回 `idle` |
| `say(文字)` | 純文字短句，不解讀 HTML。約 2.5 秒加每字 0.12 秒後消失；新的取代舊的，空字串只收起 |
| `goTo(目標)` | 走到頁面上的元素或一段文字旁邊並指著它，見下方「走動指引」。0.12.0 起；文字範圍與 `mark` 從 0.13.0 起 |
| `setWalk(true 或 false)` | 執行中切換能不能走動；關閉時走回原位。0.12.0 起 |
| `setEquip(部位, 裝備代號)` | 換裝，`null` 是脫下。0.15.0 起，見「大小、裝備與配色」 |
| `setPalette(配色代號)` | 換配色，`null` 是原本的顏色。0.15.0 起 |
| `options()` | 查可選的裝備、配色和目前的選擇；0.16.0 起也有食物和玩具（`play`）。0.15.0 起 |
| `play(食物或玩具代號)` | 開始餵食或丟球，`null` 是收起，見「餵食與丟球」。0.16.0 起 |
| `setTheme('dark' 或 'light')` | 切換說話框與地面影子的深淺，`dark` 以外都當作淺色。0.16.0 起 |
| `destroy()` | 移除全部節點、計時器、監聽與觀察器，可重複呼叫；之後呼叫其他方法沒有作用 |

v1 的名稱與意義不改。要改到不相容時，另出 `apiVersion` 2，並保留 v1。

各狀態用的是現有的表情與動作，對照表在 `apps/embed/assistant-widget.js` 的 `STATES`；角色沒有那個動作時退回待機。

## 走動指引

```js
field.scrollIntoView({ block: 'center' });     // 捲動由網站負責
if (await pet.goTo(field)) pet.say('在這裡選日期');
await pet.goTo(null);                          // 走回原位
```

- 牠只在 `goTo()` 時離開容器，平常不會散步。距離超過 400 px 用跑的，較近用走的。到了之後手和眼睛對準目標，狀態變成 `guiding`；離開時恢復 `idle`。
- 走到了回傳 `true`。沒有開啟走動、目標在畫面外超過 1 秒、旁邊沒有空位、參數不是元素也不是 `Range`，或中途被另一次 `goTo()`、`setWalk(false)`、`destroy()` 取代，都回傳 `false`，不會 reject。**回傳 `false` 時網站仍要用自己的方式標示目標**，教學不能只靠角色。
- `goTo(null)` 是「回原位」，所以找不到元素時（`querySelector` 會得到 `null`）要先自己檢查。
- 牠的手很短，按鈕或文字排得密時只看手勢不容易分辨，建議開啟 `mark`。框在走到之後才出現，離開時收起；不擋點擊，也不改動網頁的元素。框畫在容器的圖層，外緣比目標大 5 px。
- 位置依序找左右兩側、上方、下方，不蓋住目標、不走出視窗，但**可能蓋到旁邊的其他元素**，那裡的點擊會變成啟動小幫手。做完請讓牠回去。
- 目標移動或頁面捲動時會跟著。目標消失超過 1 秒就自己走回原位。
- 元件只讀取元素的位置，不讀內容，也不會替使用者點擊或填寫。目標要在同一份文件裡，不支援 iframe 內的元素，也不支援輸入框（`textarea`、`input`）裡的某一行。
- 固定或走動是網站的設定；要給使用者選擇時，開關與記住偏好都由網站負責。
- 容器的 `z-index` 要高於頁面內容。原生 `<dialog>` 用 `showModal()` 開啟時會蓋住牠，這時把容器搬進對話框，見「移動容器」。
- 開啟「減少動態效果」時不走也不跑，直接出現在目標旁，手勢和框照樣顯示。

要指文字裡的某一行或某一句，傳入 `Range`；表格的一列、清單的一項直接傳元素：

```js
const node = paragraph.firstChild, text = '核對聯絡方式';     // 段落裡的文字節點
const at = node.data.indexOf(text);
if (at >= 0) {
  const range = document.createRange();
  range.setStart(node, at); range.setEnd(node, at + text.length);
  await pet.goTo(range);
}
```

請用文字內容決定範圍，不要用「第幾行」：視窗寬度或字級改變時，換行的位置會不同。範圍跨越多行時，框會圍住整塊。網頁重畫那段文字後範圍會失效，牠會走回原位，要重新建立再呼叫一次。

## 大小、裝備與配色

**大小**：直接改容器的 `width`、`height`，使用中也可以，不用呼叫任何方法。角色、說話框、標示框和間距會一起縮放，以 132×144 px 為 1 倍，寬高比例不同時取較小的倍率。字最小 12 px，所以比 0.8 倍更小時只有角色繼續縮小。請改寬高，不要用 CSS 的 `transform: scale()` 或 `zoom`，指路的位置會算錯。

**裝備與配色**：只能用角色資料裡現有的項目，用 `options()` 取得清單來做選單：

```js
const { equip, palettes, palette } = pet.options();
// equip:    [{ part: 'head', name: '頭部', current: null, items: [{ id: 'crown', name: '皇冠' }, …] }, …]
// palettes: [{ id: 'sky', name: '天空藍', color: '#7CCBF3' }, …]，palette 是目前的配色代號
pet.setEquip('head', 'crown');   // true
pet.setEquip('head', null);      // 脫下
pet.setPalette('sky');           // true
```

- 部位是 `head`、`face`、`neck`、`back`、`handR`、`handL`。食物和玩具不算裝備，另外列在 `play`，見「餵食與丟球」。左右手可以同時拿東西。
- 換好回傳 `true`；部位、裝備或配色不認得，或裝備不能放在那個部位時回傳 `false`，造型不變，不會丟出錯誤。
- 牠不會記住選擇，重新掛載就回到原樣。要記住時由網站儲存，掛載後再設定一次。以後的版本可能增減項目，所以存起來的代號要能接受回傳 `false`。
- `options()` 回傳的是副本。看板、旗子和名牌的字是固定的，目前不能改。
- 手上的東西會超出容器（容器 132×144 時，側邊最多約 35 px，做動作時會再多一點），超出的部分不接收點擊。說話框會排在它上面，指路時也會站遠一點，不蓋住目標。

## 餵食與丟球

```js
const { play } = pet.options();              // [{ id: 'pudding', name: '布丁', kind: 'food' }, …, { id: 'ball', name: '小皮球', kind: 'toy' }]
const eaten = await pet.play('pudding');     // 吃完是 true
pet.play('ball');
pet.play(null);                              // 隨時收起
```

- **食物**：跟著指標，點一下放在頁面上，牠會走過去吃。觸控時按住、移動、放開。
- **球**：按住甩一下再放開，球在視窗範圍內反彈、滾動；牠追到後叼回指標旁，放在腳邊，抓起來可以再丟。
- **結束**：`play(null)`、Esc、滑鼠右鍵、`goTo()`、`setWalk(false)`、容器被隱藏或 `destroy()` 都會馬上收起，牠再走回原位。30 秒沒放下、沒吃到或沒撿到，或球放在腳邊 15 秒沒人拿，也會自己收起。
- **回傳值**：結束時才 resolve。吃完，或球至少撿回來一次是 `true`；中途收起、代號不認得、容器隱藏是 `false`。`play(null)` 回傳剛才有沒有在玩。不會 reject。
- **需要 `walk: true`**：沒有開啟走動時球回傳 `false`，食物要直接放到牠身上才會吃。
- **鍵盤**：用指標才能放食物和丟球。給鍵盤使用者的按鈕請呼叫 `pet.play('pudding', { direct: true })`，牠會在原地直接吃；球沒有這個方式。
- **拿在指標上的時候**，整個視窗的點擊都由元件接收，不會按到網頁；放下後就恢復。用 `showModal()` 開啟的對話框會蓋在上面，在對話框裡玩時先把容器搬進去。Esc 也會照常傳給網頁，可能同時關閉對話框。
- 玩的時候牠會說角色資料裡現成的短句（例如「焦糖的部分最好吃」），網站正在用 `say()` 顯示提示時不會蓋掉。這時呼叫 `setState()`，結束後才會顯示。
- 開啟「減少動態效果」時，牠不走路、球不飛也不彈，直接出現在食物或球旁邊。

## 移動容器

掛載期間可以做下面兩件事，不用重新掛載。這是 v1 保證支援的用法（0.14.0 起有測試）：

- **改變位置**：直接改容器的 `left`、`top` 等樣式。在原位時牠馬上跟著容器；已經離開去指路時，牠留在畫面上原來的地方，`goTo(null)` 會回到容器的新位置。
- **搬到別的父元素**：例如搬進用 `showModal()` 開啟的 `<dialog>`，關閉時再搬回 `<body>`。搬完可以立刻呼叫 `goTo()`、`say()`，不用等下一個畫面。先搬再開啟、先開啟再搬都可以。

```js
dialog.showModal(); dialog.append(container);
if (await pet.goTo(field)) pet.say('填這一格');
// 關閉時
dialog.close(); document.body.append(container);
await pet.goTo(null);
```

要注意的地方：

- 只能在同一份文件裡搬，不能搬進 iframe。
- 容器用 `position: fixed` 時，對話框不要設 `transform`、`filter` 或 `contain`，否則位置會改以對話框為準，超出的部分也可能被切掉。
- 容器所在的對話框關著（或容器是 `display: none`）時，牠會停止繪製並直接回到原位，`goTo()` 回傳 `false`。
- 瀏覽器搬動元素時會取消它的焦點；鍵盤焦點原本在牠身上時，由網站放回去。
- 讓使用者拖移時，用指標事件移動容器，並在容器加上 `touch-action: none`，否則觸控拖動會變成捲動頁面。要用 `setPointerCapture()` 時，等移動幾 px 之後再呼叫；一按下就呼叫，瀏覽器會把點擊送給容器，牠就收不到。

## 放進網站

- **容器**：建議 132×144 px；要改大小時維持差不多的比例。整個容器都是可以點的範圍，所以不要留太大。位置與 `z-index` 由網站決定。
- **留白**：提示寬最多 260 px，出現在頭頂（戴帽子時是帽子頂端）上方約 8 px（隨大小縮放），左右自動避開視窗邊緣；上方放不下時改到腳下約 8 px。兩行約 62 px 高，會和容器的上半部重疊，所以 132×144 的容器上方留 40 px 就夠；戴高帽子或拿看板、雨傘時留 90 px，放大時依倍率增加。提示本身不接收點擊，和容器重疊的部分等於點到小幫手。提示在上方時，頭上的「？」等符號會先收起。容器和上層不要設 `overflow: hidden`，動作時左右也可能超出約 6 px。
- **焦點**：按鈕在 Shadow DOM 裡，所以 `container.querySelector('button')` 找不到。開選單前記下 `document.activeElement`，關閉後對它呼叫 `focus()`，或直接用 `container.firstElementChild.focus()`。
- **點外面就關閉的選單**：啟動角色的那次點擊也會傳到 `document`。判斷時排除 `container.contains(event.target)`，否則選單會一開就關。
- **載入太久**：介面沒有取消或逾時。網站若等不及先放棄，要在它稍後完成時呼叫 `destroy()`。角色載入失敗時，網站要有自己的普通按鈕。
- **CSP**：`script-src 'self'; connect-src 'self'` 就夠，不需要 `unsafe-inline`、`unsafe-eval`，也不需要圖片或字型來源。
- **瀏覽器**：需要 ES module、Shadow DOM、`adoptedStyleSheets`、`Object.hasOwn`，大約是 Chrome／Edge 93、Firefox 101、Safari 16.4 以後。
- **減少動態效果**：跟著系統設定，開啟時只換表情、不播動作。
- **傳進來的內容**：只傳預先寫好、沒有個資的短句。介面約定不是安全沙箱：這是在同一頁執行的程式碼，請只用核對過雜湊的固定版本。

## 打包

```powershell
node tools/package-assistant.mjs
```

需要 Node.js 22.12 以上，不用安裝套件。產出 `apps/embed/dist/doro-assistant-<版本>/`（不進版本庫），根目錄的 `assistant-widget.js` 是入口。整個資料夾可以搬到任何路徑，不會再讀這個 repo、CDN 或桌寵。相同的原始碼會產生完全相同的檔案；`SHA256SUMS` 可用 `sha256sum -c SHA256SUMS` 核對。

- 請保留資料夾內的結構與聲明檔，不要再經過打包工具：`view.js` 裡有一段用不到的 3D 動態載入，打包工具會找不到它。
- 伺服器要以 `text/javascript` 提供 `.js`、`application/json` 提供 `.json`。
- 換版本時換資料夾名稱，不要覆蓋舊的，瀏覽器快取才不會混用兩版。

## 示範與測試

- 示範頁：`apps/embed/assistant-demo.html`，用 `serve.ps1` 開 http://localhost:5173/apps/embed/assistant-demo.html。
- `node --test tests/assistant-widget.test.mjs`：套件內容、雜湊、匯入沒有副作用（包含在 `npm test`）。
- `node tests/assistant-widget-browser.mjs [截圖資料夾]`：把套件搬到獨立的靜態網站，用真的瀏覽器測點擊、觸控、鍵盤、狀態、提示與它的位置、深色、縮放、換裝與配色、餵食與丟球、走動指引、跑步與指物、移動容器與搬進對話框、拖移、反覆掛載與卸載、缺檔、網路請求，以及原有的嵌入寵物，約兩分鐘。同時開兩個瀏覽器，電腦閒著時用 `JOBS=4` 比較快；太忙時會逾時。預設用 Edge；`BROWSER=<firefox.exe 的路徑>` 用真的 Firefox 跑同一套，不用安裝別的東西；`BROWSER=webkit:<裝了 playwright-core 的資料夾>` 用 WebKit（Safari 的核心）。
- 手機檢查頁：`apps/embed/phone-check.html`，用手機打開 https://yckao5888.github.io/doro_avatar/apps/embed/phone-check.html ，照指示點、滑、餵食、丟球、轉向，約兩分鐘，最後複製結果。不會傳送任何資料。上面的測試也會用模擬的觸控跑這一頁。

驗證到哪裡見 [STATUS.md](STATUS.md) 的「實機驗證」。還沒驗證：真的 Safari、實體手機、螢幕報讀軟體。
