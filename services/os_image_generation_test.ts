/**
 * OS image generation test (matrix item image.generation, 2026-12-02).
 *
 * Pure-module test — no server, no DOM, no model, no live network:
 * every fetch is a mock. Verifies the real image path:
 *   (1) the Pollinations URL is built in CODEXA's exact shape
 *       (model=flux, nologo, seed/size);
 *   (2) magic-byte sniffing accepts real PNG/JPEG/GIF/WebP and
 *       rejects non-image bytes;
 *   (3) worker-first: a 200 from POST /image/generate with real PNG
 *       bytes returns provider workers-ai and verified bytes;
 *   (4) worker down (500) falls back to direct Pollinations and the
 *       returned imageUrl IS the Pollinations URL (displayable);
 *   (5) both providers failing throws IMAGE_GENERATION_FAILED naming
 *       both causes — never a placeholder image;
 *   (6) empty prompt is rejected; non-image bytes are rejected;
 *       sizes clamp to 256–2048;
 *   (7) the registry entry is real end to end: execute() through the
 *       runtime adapter returns verified bytes + evidence, and
 *       executeWithAudit() writes one hashed SovereignLedger entry
 *       (the chain still verifies afterwards);
 *   (8) the three panels that called the never-existent usecloud_ai()
 *       hook now use the real hooks (static pin).
 *
 * Run: npx tsx services/os_image_generation_test.ts
 * (coordinator wires it into `npm test`; it needs no server).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildPollinationsUrl,
  sniffImageContentType,
  generateImage,
  generateImageFromPrompt,
  resolveDisplayUrl,
  CODEXA_IMAGE_ENDPOINT
} from '../lib/imageGeneration';
import { capabilityRegistry as runtimeRegistry } from '../src/nvk/capabilities/CapabilityRegistry';
import { unifiedCapabilityRegistry } from '../src/nvk/capabilities/CanonicalCapabilityRegistry';
import { sovereignLedger } from '../services/SovereignLedger';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01, 0x02, 0x03, 0x04]);
const GIF_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x02]);
const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x01, 0x02]);
const HTML_BYTES = new TextEncoder().encode('<!doctype html><html><body>nope</body></html>');

function imageResponse(bytes: Uint8Array, contentType: string, extraHeaders: Record<string, string> = {}): Response {
  return new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: { 'Content-Type': contentType, ...extraHeaders }
  });
}

/** Mock fetch: worker answers per `worker`, Pollinations per `pollinations`. */
function mockFetch(worker: Response | Error, pollinations: Response | Error): typeof fetch {
  return (async (url: string) => {
    if (String(url).startsWith(CODEXA_IMAGE_ENDPOINT)) {
      if (worker instanceof Error) throw worker;
      return worker;
    }
    if (String(url).includes('image.pollinations.ai')) {
      if (pollinations instanceof Error) throw pollinations;
      return pollinations;
    }
    throw new Error(`unexpected fetch URL: ${url}`);
  }) as unknown as typeof fetch;
}

async function runTests() {
  // 1. URL shape — CODEXA's exact Pollinations form.
  const url = buildPollinationsUrl('a red watch face', 42, 1024, 768);
  check(
    'Pollinations URL matches CODEXA shape (encoded prompt, model=flux, nologo, seed/size)',
    url === 'https://image.pollinations.ai/prompt/a%20red%20watch%20face?seed=42&width=1024&height=768&nologo=true&model=flux',
    url
  );

  // 2. Magic-byte sniff.
  check('sniff accepts PNG', sniffImageContentType(PNG_BYTES) === 'image/png');
  check('sniff accepts JPEG', sniffImageContentType(JPEG_BYTES) === 'image/jpeg');
  check('sniff accepts GIF', sniffImageContentType(GIF_BYTES) === 'image/gif');
  check('sniff accepts WebP', sniffImageContentType(WEBP_BYTES) === 'image/webp');
  check('sniff rejects HTML bytes', sniffImageContentType(HTML_BYTES) === null);
  check('sniff rejects empty bytes', sniffImageContentType(new Uint8Array(0)) === null);

  // 3. Worker first: real PNG bytes, provider header honoured.
  {
    const out = await generateImageFromPrompt('a red watch face', {
      fetchImpl: mockFetch(
        imageResponse(PNG_BYTES, 'image/png', { 'X-Image-Provider': 'workers-ai' }),
        imageResponse(JPEG_BYTES, 'image/jpeg')
      )
    });
    check('worker success returns verified PNG bytes', out.byteLength === PNG_BYTES.length && out.contentType === 'image/png');
    check('worker success reports provider workers-ai', out.provider === 'workers-ai', out.provider);
    check('worker success names the FLUX model', out.model === '@cf/black-forest-labs/flux-1-schnell', out.model);
    check('worker path has no stable URL (bytes are the artifact)', out.imageUrl === null);
    const display = resolveDisplayUrl(out);
    check('worker bytes resolve to a displayable blob: URL', typeof display === 'string' && display.startsWith('blob:'), String(display));
  }

  // 4. Worker down → Pollinations fallback, imageUrl IS the URL.
  {
    const out = await generateImage(
      { prompt: 'a green mech', width: 512, height: 512, seed: 7 },
      { fetchImpl: mockFetch(new Error('worker down'), imageResponse(JPEG_BYTES, 'image/jpeg')) }
    );
    check('fallback returns verified JPEG bytes', out.byteLength === JPEG_BYTES.length && out.contentType === 'image/jpeg');
    check('fallback provider is pollinations', out.provider === 'pollinations');
    check(
      'fallback imageUrl is the Pollinations URL itself',
      out.imageUrl === 'https://image.pollinations.ai/prompt/a%20green%20mech?seed=7&width=512&height=512&nologo=true&model=flux',
      String(out.imageUrl)
    );
    check('fallback display URL is the same URL', resolveDisplayUrl(out) === out.imageUrl);
  }

  // 5. Both providers failing → honest error naming both, no image.
  {
    let message = '';
    try {
      await generateImageFromPrompt('a red watch face', {
        fetchImpl: mockFetch(new Error('worker boom'), new Response('bad gateway', { status: 502 }))
      });
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    check(
      'both providers failing throws IMAGE_GENERATION_FAILED naming both causes',
      message.startsWith('IMAGE_GENERATION_FAILED:') && message.includes('worker boom') && message.includes('502'),
      message
    );
  }

  // 6. Input validation + verification.
  {
    let message = '';
    try {
      await generateImageFromPrompt('   ');
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    check('empty prompt is rejected, never rendered', message.startsWith('IMAGE_PROMPT_REQUIRED:'), message);
  }
  {
    // Worker returns HTML with an image content-type claim: magic wins.
    let message = '';
    try {
      await generateImageFromPrompt('a red watch face', {
        fetchImpl: mockFetch(
          imageResponse(HTML_BYTES, 'image/png'),
          imageResponse(HTML_BYTES, 'image/jpeg')
        )
      });
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    check('non-image bytes are rejected even when the header claims image/*', message.includes('IMAGE_NOT_VERIFIED'), message);
  }
  {
    const small = await generateImage({ prompt: 'x', width: 50, height: 99999 }, {
      fetchImpl: mockFetch(new Error('skip worker'), imageResponse(JPEG_BYTES, 'image/jpeg'))
    });
    check('sizes clamp to 256–2048', small.width === 256 && small.height === 2048, `${small.width}x${small.height}`);
  }

  // 7. Registry end to end (global fetch stubbed — the registry
  // resolves fetch at call time, like web.search).
  const nativeFetch = globalThis.fetch;
  try {
    (globalThis as any).fetch = mockFetch(
      imageResponse(PNG_BYTES, 'image/png', { 'X-Image-Provider': 'workers-ai' }),
      imageResponse(JPEG_BYTES, 'image/jpeg')
    );
    const cap = runtimeRegistry.getCapability('image.generation');
    check('registry image.generation is available', !!cap && cap.available === true);
    const out: any = await cap!.execute({ prompt: 'a red watch face' });
    check(
      'registry execute returns verified bytes + display URL + evidence',
      out.verified === true &&
        typeof out.imageUrl === 'string' &&
        out.imageUrl.startsWith('blob:') &&
        out.byteLength === PNG_BYTES.length &&
        out.contentType === 'image/png' &&
        Array.isArray(out.evidence) &&
        out.evidence.length > 0 &&
        out.evidence[0].reference === 'image.generation:workers-ai:' + out.seed,
      JSON.stringify({ verified: out.verified, byteLength: out.byteLength, ref: out.evidence?.[0]?.reference })
    );
    check(
      'registry verify accepts the real result',
      await unifiedCapabilityRegistry.get('image.generation')!.verify!({ prompt: 'x' }, out)
    );
    check(
      'registry verify rejects a result with no verified bytes',
      (await unifiedCapabilityRegistry.get('image.generation')!.verify!({}, { imageUrl: 'https://example.com/x.png', byteLength: 0, contentType: 'image/png' })) === false
    );

    // Audited path: one hashed ledger entry, chain still verifies.
    const before = sovereignLedger.getEntries().length;
    const audited = await unifiedCapabilityRegistry.executeWithAudit('image.generation', { prompt: 'a red watch face' });
    const after = sovereignLedger.getEntries();
    check('executeWithAudit succeeds for image.generation', audited.success === true, JSON.stringify(audited.error));
    check('executeWithAudit wrote exactly one ledger entry', after.length === before + 1, `${before} -> ${after.length}`);
    const entry = after[after.length - 1];
    check(
      'ledger entry is the image generation with hashed evidence',
      entry.capabilityId === 'image.generation' &&
        entry.status === 'success' &&
        typeof entry.entryHash === 'string' &&
        entry.entryHash.length > 0 &&
        entry.evidence.length > 0,
      JSON.stringify(entry && { id: entry.capabilityId, status: entry.status })
    );
    const chain = await sovereignLedger.verifyChain();
    check('ledger chain still verifies after the image entry', chain.valid === true, JSON.stringify(chain));
  } finally {
    globalThis.fetch = nativeFetch;
  }

  // 8. Panels: the dead hook is gone (static pin).
  // NOTE 2026-12-07: DriftArchivePanel was deleted outright (dead panel),
  // so it no longer appears here — the two live image panels remain.
  const root = join(import.meta.dirname, '..');
  const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
  for (const [file, hook] of [
    ['components/panels/DreambloomGenesisPanel.tsx', 'useImageGeneration'],
    ['components/panels/CodexAvatarGeneratorPanel.tsx', 'useImageGeneration']
  ] as const) {
    const src = read(file);
    check(
      `${file} no longer calls the never-existent usecloud_ai()`,
      !/= usecloud_ai\(\)/.test(src),
      'still calls usecloud_ai()'
    );
    check(`${file} uses the real ${hook} hook`, src.includes(hook), `missing ${hook}`);
  }
}

await runTests();

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll OS image generation checks passed.');
