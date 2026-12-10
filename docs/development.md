# Legato 開發說明

功能介紹請看 [README](../README.md)。這份文件寫給想了解程式怎麼運作、或想自己跑起來的人。

## 設計重點

- **文字譜是唯一的資料來源**：在五線譜上做的每一個編輯，都是對文字譜的一小段修改（`edit.ts`）；文字轉 ABC 時會記下每一行的位置（`format.ts`），點譜面才能對回文字。所以復原／重做、分享、匯出、「原始文字」看到的都是同一份資料，不會有兩份不同步。
- **播放和亮音同步**：每個聲部有自己的音量節點，「只聽這部」、靜音、加強可以在播放中即時切換。音色取樣只有約 3 秒，長音靠在取樣穩定的段落找循環點延長（`loop.ts`），避免接縫有雜音。
- **大部分事情都在瀏覽器裡做完**：譜存在 localStorage，不用註冊；MusicXML 解析、PDF 和圖片、MIDI、MP3（離線合成，Web Worker 編碼，不卡畫面）都在本機完成。只有分享和照片辨識會用到伺服器。
- **分享連結有期限**：短網址的譜存在 Vercel Blob，可選 1 小時、1 天、1 週。分享頁會先輸出標題和預覽圖，傳到 LINE 才有漂亮的預覽卡片。
- **匯入後自動檢查**：每小節拍數、各聲部小節數都會檢查，辨識錯的地方列成提醒，點一下就跳到那個小節修。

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

## 本機開發與部署

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 輸出到 dist/
```

**PDF／照片自動辨識**（選用）：把 `.env.example` 複製成 `.env`，填入 `ANTHROPIC_API_KEY`，重新啟動 `npm run dev`。辨識服務是 Vite 開發伺服器上的 `POST /api/recognize`，模型設定在 `server/recognize.ts` 開頭。部署成靜態網站時不會有這個服務，匯入照片會提示改用「用 ChatGPT／Gemini 轉換照片」。

**部署到 Vercel**：專案是一般的 Vite 靜態網站，`npx vercel --prod` 即可。`.vercelignore` 會排除 `.env` 和 `samples/`。

**辨識伺服器（`omr/`）**：PDF 和照片送到這台伺服器，用 [Audiveris](https://github.com/Audiveris/audiveris) 辨識成 MusicXML，不經過 AI。辨識完會再做兩件事：修正拍子算不對的小節（`repair.mjs`，例如漏讀的休止符、譜上沒印的三連音），以及把歌詞放到對的音上（`lyrics.mjs`，從打譜軟體匯出的 PDF 直接讀文字，掃描檔才用 OCR）。自動修正過的地方會列在匯入後的譜最上面。前端用 `.env` 的 `VITE_OMR_URL` 指到這台伺服器。

部署：先 commit，再執行 `omr/deploy.sh`。它會複製 `omr/` 裡所有 git 追蹤的檔案、確認伺服器沒有工作在跑、比對檔案、重新建置，再檢查容器裡每個模組都能載入。不要手動一個一個傳檔案。改了辨識結果的處理方式時，記得把 `src/legato/importer.ts` 的 `OMR_CACHE` 版本加一，讓辨識過的檔案重新跑。
