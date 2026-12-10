# Legato

**在網頁上看譜、改譜、分聲部練習。** 給詩班、樂團和每一個想練好自己那一部的人。

打開就有五線譜：按播放，正在唱的音會一個一個亮起來；只聽自己的聲部、選一段反覆練、調慢速度、轉調都只要點一下。想改譜，直接在譜上點音符按數字就好。所有資料都存在自己的瀏覽器裡，不用註冊。

**👉 直接打開：[legato.taiming.me](https://legato.taiming.me)**

![播放中：四個聲部正在唱的音一起亮起](docs/screenshots/playing.png)

## 功能

### 分聲部練習

播放時，正在唱的音和歌詞會亮起來，每個聲部各自標示：長音會一直亮到唱完，休息的聲部也看得到自己數到哪裡。

- **選一段反覆練**：點一個音設起點，按住 Shift 再點另一個音，就會選取一段小節（藍色）。可以選「循環播放」或「播放一次」。手機上按「選取範圍」再點結束的音。
- **只聽自己的聲部**：上方「練習設定」→ 聲部，有「只聽這部」「靜音」「加強這部」和音量。沒在聽的聲部會變淡，眼睛跟著耳朵走。
- **練習速度**、**轉調**（選調或按 ♭ ♯），不會改到原本的譜。
- **節拍器**：可以跟著譜一起打拍（「播放打拍」），也可以單獨開一個節拍器練習。

![選取第 2–3 小節循環播放](docs/screenshots/range.png)

![只聽 Alto：其他聲部變淡](docs/screenshots/practice.png)

### 在譜上直接編輯

按譜右上方的「✎ 編輯」，點一個音就能改，用數字 1–7 代表 C D E F G A B，不需要學任何寫法。

![譜面編輯：選中的音，以及 Google 文件風格的工具列](docs/screenshots/edit.png)

| 按鍵 | 作用 |
|---|---|
| `1`–`7` | 把選中的音改成 C D E F G A B（固定唱名，1 = C、4 = F，不管什麼調；照調號升降），然後自動跳到下一個音，可以一路打下去。⌨ 選單可以改成首調（1 = 該調的 Do） |
| `0` | 改成休止符 |
| `+` | 在後面新增一個音（虛線空位），再按數字決定音高 |
| `↑` `↓` | 升降半音 |
| `⌘/Ctrl` + `↑` `↓` | 升降八度 |
| `←` `→` | 上一個／下一個音 |
| `Alt` + `↑` `↓` | 換聲部 |
| `W` `H` `Q` `E` `S` | 全音符、二分、四分、八分、十六分音符 |
| `.` `-` | 附點、連結線 |
| `Backspace` | 往前刪（變成休止符，小節拍數不變；連按一直往前） |
| `⌘/Ctrl` + `Z` | 復原（加 Shift 重做） |

- 改長、改短一個音，小節會自動補休止符或借後面的拍子，拍數永遠正確。
- 符槓依拍子自動分組，休止符照拍子對齊（依《Behind Bars》的記譜規則）。
- 工具列還有力度（pp–ff）、延長記號、斷音、重音。

### 聲部管理

點譜上的聲部名稱，可以改名、換樂器、改樂器調（例如 B♭ 小號、C 調小號）、調整順序、只聽這部、複製一份來改、刪除。工具列的「聲部」選單可以新增聲部：人聲、鍵盤、弦樂、木管、銅管和打擊樂器都有，交響樂也行。

![點聲部名稱跳出的選單](docs/screenshots/voice-menu.png)

- **移調樂器**：B♭ 小號、F 調法國號等，會顯示演奏者實際看的譜，播放時還是實際音高。數字鍵照那個聲部譜上寫的音（固定唱名時 1 是譜上的 C）。
- **爵士鼓**：數字鍵變成選鼓（1 大鼓、2 小鼓、3 腳踏鈸……），Shift + 數字可以把幾個鼓疊在同一拍。

### 匯入

☰ 譜庫 →「⬆ 匯入檔案」：

| 檔案 | 處理方式 |
|---|---|
| Legato 文字檔（.txt） | 直接讀取 |
| ABC 記譜法（.abc） | 自動轉成 Legato |
| MusicXML（.musicxml、.mxl、.xml） | 在瀏覽器裡轉換：多聲部、和弦、延音、三連音、歌詞、力度、反覆、移調樂器 |
| PDF、照片 | 本機開發模式下送到伺服器，用 Claude 辨識（需要 API 金鑰，見下方） |

**用自己的 ChatGPT／Gemini／Claude 轉換照片**：譜庫 →「📷 用 ChatGPT／Gemini 轉換照片」。Legato 會複製轉換用的提示詞並打開你選的 AI，你把照片拖進去，再把 AI 的回覆貼回來就好，不用另外付費。可以選只轉人聲、只轉某幾頁。

> 一般聊天 AI 讀多聲部的五線譜常常出錯（調號、小節數都可能讀錯），結果請一定對照原譜檢查。正式要用的譜，建議用 MuseScore、Audiveris、PlayScore 2 這類樂譜辨識軟體轉成 MusicXML 再匯入。

所有匯入的譜都會自動檢查每小節拍數和各聲部的小節數，有問題的地方會用 `//` 註解列在譜的最上面。

### 其他

- **下載與匯出**：上方的 ⬇ 會開一個匯出視窗，先選格式：MP3 練習音檔（手機點開就能聽，可以傳 LINE）、PDF（A4 分好頁，可以印）、PNG／JPG 圖片、MusicXML（Sibelius、MuseScore、Finale、Dorico 都能開）、MIDI、Legato 檔（備份、轉傳）或 ABC。MusicXML 和 MIDI 可以只選某幾個聲部，MIDI 還能指定第幾到第幾小節（也能直接用譜上選取的範圍）。檔名可以改。匯出都是實際音高，轉調會套用進去。
- **拖曳匯入**：把檔案拖進網頁任何地方放開就會匯入。
- **分享**：上方的分享按鈕 → 選連結有效 1 小時、1 天或 1 週 →「🔗 複製連結」，對方在期限內打開，譜就會加進他的譜庫。也可以按「顯示 QR Code」讓大家用手機相機掃，或下載成圖片放進週報、群組。QR Code 在瀏覽器裡產生，連結不會送到其他網站。
- **下載檔案**：⬇ 下載與匯出 → 選「Legato 檔」，或譜庫裡每份譜旁的 ⬇，存成 `.legato.txt`，可以離線保存、用 LINE 或 Email 轉傳；對方用「⬆ 匯入檔案」就能加進譜庫。
- **譜庫**：專案 → 譜，可以新增、複製、改名、刪除。譜不會上傳到雲端，只存在這個瀏覽器的 localStorage；只有自己按分享或用 AI 轉換照片時，譜才會離開這台裝置。
- **深色模式**、**手機版**、縮放（右下角）、小節數顯示方式。

<p>
  <img src="docs/screenshots/export.png" alt="下載與匯出：MP3、PDF、圖片、MusicXML、MIDI 等格式" width="49%">
  <img src="docs/screenshots/share.png" alt="分享：有期限的連結與 QR Code" width="49%">
</p>

<p>
  <img src="docs/screenshots/library.png" alt="譜庫：專案和譜都存在這個瀏覽器" width="66%">
</p>

<p>
  <img src="docs/screenshots/dark.png" alt="深色模式" width="66%">
  <img src="docs/screenshots/phone.png" alt="手機版" width="24%">
</p>

## 進階：文字譜

一般使用不需要看懂文字譜，在譜上點一點就能編輯。每份譜底下還是一段文字，收在「練習設定」的「原始文字」分頁裡。改那裡和改五線譜是同一份資料。

<details>
<summary>文字譜的寫法</summary>

音符用 [ABC 記譜法](https://abcnotation.com/wiki/abc:standard:v2.1)，外面加一層像 Markdown 的寫法：

```
# 歡樂頌 Ode to Joy
composer: L. v. Beethoven
key: C          // 調號，例如 G、Bb、Am
meter: 4/4      // 拍號
tempo: 96       // 每分鐘幾個四分音符
transpose: 2    // 轉調半音數（可省略，用介面調整）

## Soprano {instrument: choir}
E E F G | G F E D | C C D E | E3/2 D/2 D2 |
> Freu-de, schö-ner Göt-ter-fun-ken, Toch-ter aus E-ly-si-um,

## Bass {clef: bass, instrument: choir}
C, C, F,, G,, | G,, G,, C, G,, | C, C, G,, C, | C,3/2 G,,/2 G,,2 |
```

- `## 名稱 {設定}` 開始一個聲部。設定有 `clef`（treble、bass、alto、tenor、treble-8、perc）、`instrument`、`in`（移調樂器：`Bb`、`Eb`、`F`、`A`、`G`、`Bb-low`、`Eb-low`、`octave`）。
- 一個字母是一拍（四分音符）：`C2` 兩拍、`C/2` 半拍、`C3/2` 附點四分、`z` 休止符、`^` 升、`_` 降、`=` 還原。
- `C` 是中央 Do，小寫 `c` 高八度，`c'` 再高八度，`C,` 低八度。
- `>` 開頭的行是上一行音符的歌詞；`_` 延長前一個字，`*` 跳過一個音。
- `//` 之後是註解。

完整範例：[`samples/歡樂頌.legato.txt`](samples/歡樂頌.legato.txt)（四部合唱加歌詞，也是打開網站時的預設譜）。可以從譜庫的「⬆ 匯入檔案」匯入。

樂器：choir、oohs、piano、organ、violin、viola、cello、contrabass、strings、harp、guitar、bass、flute、oboe、clarinet、bassoon、altosax、tenorsax、trumpet、horn、trombone、tuba、drums、timpani、xylophone、marimba、glockenspiel、vibraphone。

</details>

## 開發

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 輸出到 dist/
```

**PDF／照片自動辨識**（選用）：把 `.env.example` 複製成 `.env`，填入 `ANTHROPIC_API_KEY`，重新啟動 `npm run dev`。辨識服務是 Vite 開發伺服器上的 `POST /api/recognize`，模型設定在 `server/recognize.ts` 開頭。部署成靜態網站時不會有這個服務，匯入照片會提示改用「用 ChatGPT／Gemini 轉換照片」。

**部署到 Vercel**：專案是一般的 Vite 靜態網站，`npx vercel --prod` 即可。`.vercelignore` 會排除 `.env` 和 `samples/`。

**辨識伺服器（`omr/`）**：PDF 和照片送到這台伺服器，用 [Audiveris](https://github.com/Audiveris/audiveris) 辨識成 MusicXML，不經過 AI。辨識完會再做兩件事：修正拍子算不對的小節（`repair.mjs`，例如漏讀的休止符、譜上沒印的三連音），以及把歌詞放到對的音上（`lyrics.mjs`，從打譜軟體匯出的 PDF 直接讀文字，掃描檔才用 OCR）。自動修正過的地方會列在匯入後的譜最上面。前端用 `.env` 的 `VITE_OMR_URL` 指到這台伺服器。

部署：先 commit，再執行 `omr/deploy.sh`。它會複製 `omr/` 裡所有 git 追蹤的檔案、確認伺服器沒有工作在跑、比對檔案、重新建置，再檢查容器裡每個模組都能載入。不要手動一個一個傳檔案。改了辨識結果的處理方式時，記得把 `src/legato/importer.ts` 的 `OMR_CACHE` 版本加一，讓辨識過的檔案重新跑。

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
| `src/i18n/` | 中文、英文介面 |
| `api/` | Vercel Functions：短網址分享（`share.ts`）、分享頁的標題與預覽圖（`page.ts`、`og.ts`） |
| `server/` | 照片辨識服務（Vite 外掛） |
| `omr/` | 辨識伺服器：Audiveris、拍子修正（`repair.mjs`）、歌詞對位（`lyrics.mjs`）、部署腳本（`deploy.sh`） |

渲染用 [abcjs](https://github.com/paulrosen/abcjs)，音色用 [smplr](https://github.com/danigb/smplr)（General MIDI soundfont 與 LinnDrum 鼓機取樣）。

## 設計重點

- **文字譜是唯一的資料來源**：在五線譜上做的每一個編輯，都是對文字譜的一小段修改（`edit.ts`）；文字轉 ABC 時會記下每一行的位置（`format.ts`），點譜面才能對回文字。所以復原／重做、分享、匯出、「原始文字」看到的都是同一份資料，不會有兩份不同步。
- **播放和亮音同步**：每個聲部有自己的音量節點，「只聽這部」、靜音、加強可以在播放中即時切換。音色取樣只有約 3 秒，長音靠在取樣穩定的段落找循環點延長（`loop.ts`），避免接縫有雜音。
- **大部分事情都在瀏覽器裡做完**：譜存在 localStorage，不用註冊；MusicXML 解析、PDF 和圖片、MIDI、MP3（離線合成，Web Worker 編碼，不卡畫面）都在本機完成。只有分享和照片辨識會用到伺服器。
- **分享連結有期限**：短網址的譜存在 Vercel Blob，可選 1 小時、1 天、1 週。分享頁會先輸出標題和預覽圖，傳到 LINE 才有漂亮的預覽卡片。
- **匯入後自動檢查**：每小節拍數、各聲部小節數都會檢查，辨識錯的地方列成提醒，點一下就跳到那個小節修。

## 聯絡

由 Taiming 製作。有問題、建議或想合作，歡迎來信：[eefozeo@gmail.com](mailto:eefozeo@gmail.com)
