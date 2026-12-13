import { z } from 'zod';
import {
  AiReadingSchema,
  RsCertificateReadingSchema,
  type AiReading,
  type RsCertificateReading,
} from '@compta/domain';
import { CERTIFICATE_SYSTEM_PROMPT, SYSTEM_PROMPT } from './anthropic.js';
import { AiTimeoutError, type ReadInput, type ReceiptReader } from './reader.js';

export interface AzureOpenAiReaderOptions {
  /** Base URL of the resource, e.g. https://<resource>.services.ai.azure.com/openai/v1 */
  endpoint: string;
  apiKey: string;
  timeoutMs: number;
  /** Tests pass a fetch that records the request. */
  fetch?: typeof globalThis.fetch;
}

/** The reading schema as strict JSON Schema (every key required, no extra keys). */
const { $schema: _ignored, ...READING_JSON_SCHEMA } = z.toJSONSchema(AiReadingSchema, {
  target: 'draft-7',
}) as Record<string, unknown>;

const { $schema: _ignoredCertificate, ...CERTIFICATE_JSON_SCHEMA } = z.toJSONSchema(
  RsCertificateReadingSchema,
  { target: 'draft-7' },
) as Record<string, unknown>;

/**
 * The Responses API body for one reading: the same fixed instructions as with Claude, one image
 * or PDF as a data URL, a short instruction, structured output. Not stored, no tools.
 */
export function azureReadingRequest(input: ReadInput) {
  return azureRequest(input, {
    instructions: SYSTEM_PROMPT,
    text: 'Lis ce document et remplis les champs.',
    name: 'lecture_justificatif',
    schema: READING_JSON_SCHEMA,
  });
}

/** The same request for a retenue à la source certificate. */
export function azureCertificateRequest(input: ReadInput) {
  return azureRequest(input, {
    instructions: CERTIFICATE_SYSTEM_PROMPT,
    text: 'Lis ce certificat et remplis les champs.',
    name: 'lecture_certificat',
    schema: CERTIFICATE_JSON_SCHEMA,
  });
}

function azureRequest(
  input: ReadInput,
  o: { instructions: string; text: string; name: string; schema: Record<string, unknown> },
) {
  const data = input.bytes.toString('base64');
  const file =
    input.mime === 'application/pdf'
      ? ({
          type: 'input_file',
          filename: 'document.pdf',
          file_data: `data:application/pdf;base64,${data}`,
        } as const)
      : ({ type: 'input_image', image_url: `data:${input.mime};base64,${data}` } as const);
  return {
    model: input.model,
    instructions: o.instructions,
    input: [
      {
        role: 'user' as const,
        content: [file, { type: 'input_text' as const, text: o.text }],
      },
    ],
    text: {
      format: {
        type: 'json_schema' as const,
        name: o.name,
        strict: true,
        schema: o.schema,
      },
    },
    max_output_tokens: 4096,
    store: false,
  };
}

interface ResponsesAnswer {
  status?: string;
  output?: { type: string; content?: { type: string; text?: string }[] }[];
  error?: { message?: string } | null;
}

/** Reads documents with a model deployed on Azure AI Foundry (OpenAI Responses API). */
export function createAzureOpenAiReader(opts: AzureOpenAiReaderOptions): ReceiptReader {
  const url = `${opts.endpoint.replace(/\/+$/, '').replace(/\/responses$/, '')}/responses`;
  const doFetch = opts.fetch ?? globalThis.fetch;
  async function ask(payload: unknown): Promise<string> {
    let res: Response;
    try {
      res = await doFetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'api-key': opts.apiKey },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(opts.timeoutMs),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new AiTimeoutError();
      }
      throw error;
    }
    const body = (await res.json().catch(() => ({}))) as ResponsesAnswer;
    if (!res.ok) {
      throw new Error(
        `Azure OpenAI ${res.status}: ${body.error?.message ?? res.statusText ?? 'error'}`,
      );
    }
    const text = body.output
      ?.filter((o) => o.type === 'message')
      .flatMap((o) => o.content ?? [])
      .find((c) => c.type === 'output_text')?.text;
    if (!text) throw new Error(`No output text in the response (status ${body.status})`);
    return text;
  }
  return {
    provider: 'azure-openai',
    async read(input): Promise<AiReading> {
      return AiReadingSchema.parse(JSON.parse(await ask(azureReadingRequest(input))));
    },
    async readCertificate(input): Promise<RsCertificateReading> {
      return RsCertificateReadingSchema.parse(
        JSON.parse(await ask(azureCertificateRequest(input))),
      );
    },
  };
}
