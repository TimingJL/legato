// Sheet-music recognition: PDF / image → Legato text, using Claude.
import Anthropic from '@anthropic-ai/sdk';
import { checkScore, formatIssues, type ScoreIssue } from '../src/legato/validate';
import { TRANSCRIBE_PROMPT, extractLegato } from '../src/legato/prompt';

// Sonnet 5.5 at medium effort: about half Opus 5.5's per-token price, with less thinking.
const MODEL = 'claude-sonnet-5-5';
const EFFORT = 'medium';

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

export interface RecognizeInput {
  name: string;
  mediaType: string;
  data: string; // base64, no data: prefix
}

export interface RecognizeResult {
  text: string;
  issues: ScoreIssue[];
  model: string;
  repaired: boolean;
}



function extract(message: Anthropic.Beta.BetaMessage): string {
  return extractLegato(
    message.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join(''),
  );
}

function sourceBlock(input: RecognizeInput): Anthropic.Beta.BetaContentBlockParam {
  if (input.mediaType === 'application/pdf') {
    return {
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data: input.data },
    };
  }
  if ((IMAGE_TYPES as readonly string[]).includes(input.mediaType)) {
    return {
      type: 'image',
      source: { type: 'base64', media_type: input.mediaType as ImageType, data: input.data },
    };
  }
  throw new RecognizeError(400, `不支援的檔案類型：${input.mediaType}（支援 PDF、JPG、PNG、WebP、GIF）`);
}

export class RecognizeError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function ask(client: Anthropic, messages: Anthropic.Beta.BetaMessageParam[]) {
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    thinking: { type: 'adaptive' },
    output_config: { effort: EFFORT },
    // If the primary model declines, the API retries on a fallback model in the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: TRANSCRIBE_PROMPT,
    messages,
  });
  const message = await stream.finalMessage();
  if (message.stop_reason === 'refusal') {
    throw new RecognizeError(422, '模型拒絕處理這個檔案。');
  }
  if (message.stop_reason === 'max_tokens') {
    throw new RecognizeError(422, '樂譜太長，輸出被截斷了。請分頁上傳。');
  }
  return message;
}

export async function recognize(input: RecognizeInput, apiKey?: string): Promise<RecognizeResult> {
  const client = new Anthropic(apiKey ? { apiKey } : {});
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: 'user',
      content: [
        sourceBlock(input),
        { type: 'text', text: `Transcribe this score (file: ${input.name}) into Legato.` },
      ],
    },
  ];

  try {
    let message = await ask(client, messages);
    let text = extract(message);
    let issues = checkScore(text);
    let repaired = false;

    // One repair round: hand the measure-length problems back with the page still in context.
    if (issues.length > 0) {
      messages.push({ role: 'assistant', content: message.content });
      messages.push({
        role: 'user',
        content: `An automatic check of your transcription found these problems:\n${formatIssues(issues)}\n\nLook at those measures on the page again and fix them. Respond with the complete corrected Legato text inside <legato> tags.`,
      });
      message = await ask(client, messages);
      const fixed = extract(message);
      const fixedIssues = checkScore(fixed);
      if (fixedIssues.length <= issues.length) {
        text = fixed;
        issues = fixedIssues;
        repaired = true;
      }
    }
    return { text, issues, model: message.model, repaired };
  } catch (err) {
    if (err instanceof RecognizeError) throw err;
    if (err instanceof Anthropic.AuthenticationError) {
      throw new RecognizeError(401, 'API 金鑰無效。請檢查 .env 裡的 ANTHROPIC_API_KEY。');
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new RecognizeError(429, '請求太頻繁，請稍後再試。');
    }
    if (err instanceof Anthropic.BadRequestError) {
      throw new RecognizeError(400, `檔案無法處理：${err.message}`);
    }
    if (err instanceof Anthropic.APIError) {
      throw new RecognizeError(502, `辨識服務錯誤（${err.status}）：${err.message}`);
    }
    throw err;
  }
}
