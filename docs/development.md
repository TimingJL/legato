# Legato 開發說明

功能介紹請看 [README](../README.md)。這份文件寫給想了解程式怎麼運作、或想自己跑起來的人。

## 設計重點

- **文字譜是唯一的資料來源**：在五線譜上做的每一個編輯，都是對文字譜的一小段修改（`edit.ts`）；文字轉 ABC 時會記下每一行的位置（`format.ts`），點譜面才能對回文字。所以復原／重做、分享、匯出、「原始文字」看到的都是同一份資料，不會有兩份不同步。
- **播放和亮音同步**：每個聲部有自己的音量節點，「只聽這部」、靜音、加強可以在播放中即時切換。音色取樣只有約 3 秒，長音靠在取樣穩定的段落找循環點延長（`loop.ts`），避免接縫有雜音。
- **大部分事情都在瀏覽器裡做完**：譜存在 localStorage，不用註冊；MusicXML 解析、PDF 和圖片、MIDI、MP3（離線合成，Web Worker 編碼，不卡畫面）都在本機完成。只有分享和照片辨識會用到伺服器。
- **分享連結有期限**：短網址的譜存在 Vercel Blob，可選 1 小時、1 天、1 週。分享頁會先輸出標題和預覽圖，傳到 LINE 才有漂亮的預覽卡片。
- **匯入後自動檢查**：每小節拍數、各聲部小節數都會檢查，辨識錯的地方列成提醒，點一下就跳到那個小節修。

## 技術細節

### 資料模型：為什麼用文字，不用物件樹

一份譜就是一段文字（Legato 格式，音符用 ABC 記譜法）。每次編輯都是「改文字 → 重新解析 → 重新畫譜」。

- **好處**：
  - 只有一份資料，畫面、播放、匯出、分享都從它來，不會不同步
  - 復原、分享、存檔都只是處理一個字串
  - 人也能直接讀、直接改
  - 可以沿用 abcjs 的解析和繪製
- **代價**：在五線譜上點一個音，要能找回它在文字裡的位置。
  - `format.ts` 把 Legato 轉成 ABC 時，記下每一行原文在 ABC 裡的位置（`lineMap`），abcjs 回報被點的 ABC 位置後，再換算回原文。
  - 選取狀態只記 `{ voice, at }`：第幾個聲部、原文的第幾個字元。
  - `edit.ts`（約 1,500 行）負責把「升半音」「改成八分音符」「刪除」這些指令，轉成對原文一小段的替換，同時維持每小節拍數正確（改長一個音，後面自動借拍或補休止符）。

### 復原與重做

每次編輯前，把整份原文和當時的選取存進堆疊，最多 200 步。

- **為什麼不存差異（diff）或用指令模式（command pattern）**：一份譜通常只有幾 KB，存整份很便宜；而且「回到某個版本」不可能出錯，不用替每個指令寫反向操作。
- 一次修正很多地方的動作（例如「一次修好所有拍數錯誤」）合併成一步，按一次復原就全部回去。

### 播放時亮音，不讓 React 重畫整份譜

- 播放用 abcjs 的 `TimingCallbacks`，每個音開始時收到一個事件，裡面有這個音在 SVG 上的元素。
- 亮音是**直接改 SVG 元素的 class**，不經過 React state。一秒可能有十幾個音，如果每個音都 setState，整份譜（幾百個 SVG 元素）都會重新比對；直接改 class 只動到那幾個元素。
- 每個聲部各自記錄目前亮的音，新音只取代同一聲部的舊音；休止符也會亮，休息的聲部才知道自己數到哪裡。

### 一個時間飄移的 bug

6/8 拍、速度 100 時，亮音會越來越落後聲音。原因有兩個：

1. abcjs 的速度是以「拍號的一拍」計算（6/8 是附點四分音符），音訊這邊是以四分音符計算，要先換算：`qpm / (4 × 一拍的長度)`。
2. 換算後是 66.67，但 `TimingCallbacks` 的建構子會把它**無條件捨去成整數 66**，每拍差一點，越播差越多。

解法：建好之後再把正確的小數速度寫回去，並重新設定目標。

### 節拍器跟聲音對齊

節拍器用「預排」的方式：每 25 毫秒檢查一次，把接下來 0.2 秒內的拍子，用 Web Audio 的時鐘（`AudioContext.currentTime`）精確排好。計時器只負責「提早排」，真正發聲的時間由音訊時鐘決定，跟音符用同一個時鐘。

如果直接用 `setTimeout` 在每一拍發聲，分頁一忙或切到背景就會延遲，播久了就跟音樂對不上。

### 長音：自己找取樣的循環點

音色取樣（General MIDI soundfont）每個音只有約 3 秒，合唱的長音可能要唱 8 拍。

- smplr 可以載入網路上公開的循環點，但接縫會有高頻的嗡嗡聲。
- 所以 `loop.ts` 在解碼後的取樣上自己找：只在音量穩定的段落找、起點和終點都落在「由負轉正的零交越點」、並比對接縫前後的波形，選最像的一組，接起來才不會有爆音。
- 鋼琴、吉他、豎琴這類撥奏或敲擊的樂器本來就會衰減，不做循環。

### MP3 匯出不卡畫面

先在瀏覽器裡用離線的音訊環境，把整首合成出來（比即時播放快很多），再把 MP3 編碼丟給 Web Worker 做。編碼很吃 CPU，放在主執行緒會讓畫面凍住好幾秒。

### 分享連結

- **網址 id = 內容的雜湊 + 到期時間**。同一份譜、同樣的期限，永遠得到同一個連結；重複分享不會多存一份。
- 到期時間編在 id 裡，所以伺服器不用查資料庫就知道它什麼時候失效，快取時間也能直接設到到期為止；過期回 410。
- 存檔前檢查大小和格式（一定要像一份 Legato 譜），Vercel Blob 會在到期一天後自動刪除。
- LINE 產生預覽卡片時不會執行 JavaScript，所以 `/s/:id` 由伺服器先輸出含標題和預覽圖的 HTML（`api/page.ts`），預覽圖用 satori 在伺服器上畫（`api/og.ts`）。

### 匯入 MusicXML

在瀏覽器裡用 `DOMParser` 解析。每個（part、staff、voice）變成一個 Legato 聲部；音高一律轉成實際音高，移調樂器（例如 B♭ 小號）另外標 `in:`，顯示時再轉回演奏者看的譜。另外處理和弦、延音線、三連音、歌詞、力度、反覆記號。

### 照片和 PDF 辨識

- 前端把檔案傳到辨識伺服器（`omr/`，Docker 裡的 Audiveris），伺服器有排隊機制。工作 id 存在 localStorage，重新整理頁面會接著等，不會重新上傳、重新排隊。
- 辨識常出錯，所以辨識後自動修正：拍數不對的小節（漏讀的休止符、沒印出來的三連音）、把歌詞對到正確的音上。
- 只重新辨識壞掉的幾頁時，用 `splice.ts` 把新結果換進原譜。聲部依頁面順序配對；如果譜號不同、或旋律差超過一個八度，就拒絕替換，避免掃錯頁蓋掉正確的聲部。
- 辨識完再跑一次檢查（`validate.ts`）：拍數、各聲部小節數，以及合唱常見的誤讀，例如別的聲部都在唱、只有這部休息，或音高超出這個聲部的音域（通常是八度讀錯）。

### 記譜規則

`beam.ts` 依照《Behind Bars》（Elaine Gould）自動處理：符槓依拍子分組（單拍子以四分音符為一拍，複拍子以附點四分音符為一拍），休止符先補到下一拍再合併，整個空小節用一個全休止符。使用者只要輸入音高和長度，排版自動正確。

### 多語系

程式裡直接寫中文，中文字串本身就是 key，英文從對照表查，查不到就顯示中文。語言在載入時決定，切換語言會存下選擇並重新整理頁面。這樣寫起來最簡單、不用另外想 key 的名字，代價是不能不重新整理就切換語言。

### 資料存在瀏覽器

譜存在 localStorage：不用註冊、不用後端，也不會收集使用者的譜。代價是清除瀏覽資料就會消失、不能跨裝置同步、容量大約 5 MB。所以提供下載成檔案和分享連結，介面上也會提醒要備份。

## 已知的限制與接下來想做的

- **`App.tsx` 還是很大**（約 3,600 行）：已經拆出設定常數、復原紀錄（`useHistory`）、瀏覽器狀態的 hooks 和三個設定分頁；播放、編輯、譜庫的狀態還在同一個元件，下一步拆成 `usePlayback`、`useScoreEditor`、`useLibrary`。播放牽涉音訊、計時和畫面同步，要先補上整合測試再動。
- **測試只涵蓋純邏輯**：編輯指令、拍數檢查、符槓、匯入匯出、復原紀錄都有單元測試；畫面和播放還沒有，之後考慮用 Playwright 補幾條主要流程。
- **資料只在一台裝置上**：如果要跨裝置同步，需要帳號和後端，跟「不用註冊」的取捨要再想。

## 架構

| 檔案 | 用途 |
|---|---|
| `src/legato/format.ts` | 文字譜 → ABC；記錄每一行文字在 ABC 裡的位置，讓點譜面能對回文字 |
| `src/legato/edit.ts` | 譜面編輯：每個指令都是對文字譜的一小段修改 |
| `src/legato/tokens.ts` | ABC 音符的切分（編輯和符槓共用） |
| `src/legato/beam.ts` | 記譜規則：依拍子連符槓、休止符對齊拍子 |
| `src/legato/player.ts` | 多聲部播放器（每個聲部一個 GainNode，可即時調整）；長音用 loop 延長 |
| `src/legato/loop.ts` | 找取樣的循環點，讓長音可以比錄音（約 3 秒）更長 |
| `src/legato/measures.ts`、`metronome.ts` | 每小節的起點位置；節拍器（跟譜共用時鐘，或單獨使用） |
| `src/legato/overlay.ts` | 在譜上畫練習範圍（藍色區塊）和起點游標 |
| `src/legato/export.ts` | 匯出 MusicXML、MIDI、標準 ABC |
| `src/legato/audioExport.ts`、`mp3Worker.ts` | 匯出 MP3：在瀏覽器裡離線合成，再交給 Web Worker 編碼 |
| `src/legato/parts.ts` | 分部譜（例如「只看 Bass」），跟譜分開存 |
| `src/legato/notePlace.ts` | 把匯入留下的提醒對到譜上的小節和聲部，點了就跳過去 |
| `src/legato/omr.ts` | 上傳 PDF／照片到辨識伺服器、排隊、取回結果；重新整理也能接著等 |
| `src/legato/drums.ts` | 爵士鼓：譜上位置、音符頭、General MIDI 鼓聲、LinnDrum 取樣 |
| `src/legato/instruments.ts`、`transpositions.ts`、`keys.ts` | 樂器、移調樂器、調性 |
| `src/legato/validate.ts` | 檢查每小節拍數、各聲部小節數 |
| `src/legato/musicxml.ts`、`abc.ts` | MusicXML → Legato、標準 ABC → Legato |
| `src/legato/importer.ts`、`prompt.ts` | 匯入流程、給 AI 的轉譜提示詞與回覆解析 |
| `src/legato/library.ts`、`share.ts` | 譜庫儲存、分享連結 |
| `src/components/` | 工具列、聲部選單、抽屜、譜庫、匯出、分享、外部 AI 轉換 |
| `src/components/settings/` | 設定抽屜的「播放」「版面」「原始文字」分頁 |
| `src/app/history.ts` | 復原／重做：存整份文字和選取，最多 200 步；`useHistory` 給 React 用 |
| `src/app/hooks.ts` | `useMediaQuery`（手機版面）、`useStoredChoice`（記在 localStorage 的選項） |
| `src/app/preferences.ts`、`headerNotes.ts`、`patch.ts` | 設定的預設值與選項、譜最上面的提醒、取代／插入小節的表單 |
| `src/i18n/` | 中文、英文介面 |
| `api/` | Vercel Functions：短網址分享（`share.ts`）、分享頁的標題與預覽圖（`page.ts`、`og.ts`） |
| `server/` | 照片辨識服務（Vite 外掛） |
| `omr/` | 辨識伺服器：Audiveris、拍子修正（`repair.mjs`）、歌詞對位（`lyrics.mjs`）、部署腳本（`deploy.sh`） |

渲染用 [abcjs](https://github.com/paulrosen/abcjs)，音色用 [smplr](https://github.com/danigb/smplr)（General MIDI soundfont 與 LinnDrum 鼓機取樣）。

## 本機開發與部署

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 輸出到 dist/
npm test         # 單元測試（Vitest）
npm run lint
npm run typecheck
```

每次 push 和 pull request，GitHub Actions 會跑 lint、型別檢查、測試和 build（`.github/workflows/ci.yml`）。

測試放在被測的檔案旁邊（`*.test.ts`）。需要 `DOMParser` 的測試（MusicXML）在檔案開頭標 `// @vitest-environment jsdom`。

**PDF／照片自動辨識**（選用）：把 `.env.example` 複製成 `.env`，填入 `ANTHROPIC_API_KEY`，重新啟動 `npm run dev`。辨識服務是 Vite 開發伺服器上的 `POST /api/recognize`，模型設定在 `server/recognize.ts` 開頭。部署成靜態網站時不會有這個服務，匯入照片會提示改用「用 ChatGPT／Gemini 轉換照片」。

**部署到 Vercel**：專案是一般的 Vite 靜態網站，`npx vercel --prod` 即可。`.vercelignore` 會排除 `.env` 和 `samples/`。

**辨識伺服器（`omr/`）**：PDF 和照片送到這台伺服器，用 [Audiveris](https://github.com/Audiveris/audiveris) 辨識成 MusicXML，不經過 AI。辨識完會再做兩件事：修正拍子算不對的小節（`repair.mjs`，例如漏讀的休止符、譜上沒印的三連音），以及把歌詞放到對的音上（`lyrics.mjs`，從打譜軟體匯出的 PDF 直接讀文字，掃描檔才用 OCR）。自動修正過的地方會列在匯入後的譜最上面。前端用 `.env` 的 `VITE_OMR_URL` 指到這台伺服器。

部署：先 commit，再執行 `omr/deploy.sh`。它會複製 `omr/` 裡所有 git 追蹤的檔案、確認伺服器沒有工作在跑、比對檔案、重新建置，再檢查容器裡每個模組都能載入。不要手動一個一個傳檔案。改了辨識結果的處理方式時，記得把 `src/legato/importer.ts` 的 `OMR_CACHE` 版本加一，讓辨識過的檔案重新跑。
