import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index.js';
import {
  assessPhoneRisk,
  buildAutoTags,
  buildOsintLinks,
  normalizePhoneInput,
  resolveDisplayName,
  summarizePhoneTags,
} from '../src/server/engine/phone-lookup.js';

describe('Phone Lookup Engine (GetContact-style)', () => {
  it('normalizes Indonesian mobile, landline, and international numbers accurately', () => {
    const idMobile = normalizePhoneInput('0812-3456-7890');
    expect(idMobile.valid).toBe(true);
    expect(idMobile.normalizedPhone).toBe('6281234567890');
    expect(idMobile.e164).toBe('+6281234567890');
    expect(idMobile.formatted).toBe('+62 812-3456-7890');
    expect(idMobile.country.code).toBe('ID');
    expect(idMobile.carrier.brand).toBe('Telkomsel');
    expect(idMobile.carrier.lineType).toBe('mobile');

    const indosat = normalizePhoneInput('+62 857 1122 3344');
    expect(indosat.carrier.brand).toBe('Indosat');

    const xl = normalizePhoneInput('87899887766');
    expect(xl.normalizedPhone).toBe('6287899887766');
    expect(xl.carrier.brand).toBe('XL Axiata');

    const jakarta = normalizePhoneInput('(021) 555-1234');
    expect(jakarta.valid).toBe(true);
    expect(jakarta.carrier.lineType).toBe('landline');
    expect(jakarta.carrier.region).toContain('Jakarta');

    const sg = normalizePhoneInput('+65 9123 4567');
    expect(sg.valid).toBe(true);
    expect(sg.country.code).toBe('SG');

    const invalid = normalizePhoneInput('123');
    expect(invalid.valid).toBe(false);
  });

  it('calculates trust score & risk level from WhatsApp signals and local tags', () => {
    const safeRisk = assessPhoneRisk({
      whatsapp: {
        checked: true,
        available: true,
        accountId: 'primary',
        registered: true,
        jid: '6281234567890@s.whatsapp.net',
        profilePicUrl: 'https://example.com/pp.jpg',
        about: 'Official store',
        aboutSetAt: null,
        isBusiness: true,
        businessProfile: { category: 'Retail', description: 'Toko resmi' },
      },
      tags: [
        {
          id: 't1',
          workspaceId: 'default',
          normalizedPhone: '6281234567890',
          label: 'Toko Resmi',
          category: 'business',
          note: null,
          source: 'manual',
          createdAt: new Date().toISOString(),
        },
      ],
      carrier: { brand: 'Telkomsel', name: 'Telkomsel', lineType: 'mobile', prefix: '0812' },
    });
    expect(safeRisk.level).toBe('safe');
    expect(safeRisk.trustScore).toBeGreaterThanOrEqual(80);

    const scamRisk = assessPhoneRisk({
      whatsapp: {
        checked: true,
        available: true,
        accountId: 'primary',
        registered: false,
        jid: null,
        profilePicUrl: null,
        about: null,
        aboutSetAt: null,
        isBusiness: false,
        businessProfile: null,
      },
      tags: [
        {
          id: 't2',
          workspaceId: 'default',
          normalizedPhone: '6289911223344',
          label: 'Penipu Undian',
          category: 'scam',
          note: 'Modus minta OTP',
          source: 'manual',
          createdAt: new Date().toISOString(),
        },
      ],
      carrier: { brand: 'Tri (3)', name: 'Tri (3)', lineType: 'mobile', prefix: '0899' },
    });
    expect(scamRisk.level).toBe('danger');
    expect(scamRisk.trustScore).toBeLessThanOrEqual(30);

    const summary = summarizePhoneTags([
      {
        id: 'a',
        workspaceId: 'default',
        normalizedPhone: '62812',
        label: 'Kurir JNE',
        category: 'courier',
        note: null,
        source: 'manual',
        createdAt: '',
      },
      {
        id: 'b',
        workspaceId: 'default',
        normalizedPhone: '62812',
        label: 'kurir jne',
        category: 'courier',
        note: null,
        source: 'manual',
        createdAt: '',
      },
    ]);
    expect(summary).toHaveLength(1);
    expect(summary[0].count).toBe(2);

    // Auto-tags synthesize WA Contact, WA Business, and External API signals cleanly
    const autoTags = buildAutoTags({
      whatsapp: {
        checked: true,
        available: true,
        accountId: 'primary',
        registered: true,
        jid: '6281234567890@s.whatsapp.net',
        contactName: 'Budi Kantor',
        pushName: 'Budi S',
        verifiedName: 'PT Maju Jaya',
        profilePicUrl: null,
        about: null,
        aboutSetAt: null,
        isBusiness: true,
        businessProfile: { category: 'Retail' },
        sharedGroups: ['Grup Alumni'],
      },
      external: {
        providersUsed: ['IPQualityScore'],
        ownerName: 'Budi Santoso',
        spammer: false,
        voip: true,
        externalTags: ['Kurir JNE'],
      },
    });
    expect(autoTags.map((t) => t.label)).toContain('Budi Kantor');
    expect(autoTags.map((t) => t.label)).toContain('PT Maju Jaya');
    expect(autoTags.map((t) => t.label)).toContain('Retail');
    expect(autoTags.map((t) => t.label)).toContain('Kurir JNE');
    expect(autoTags.map((t) => t.label)).toContain('Grup: Grup Alumni');

    const disp = resolveDisplayName({
      whatsapp: {
        checked: true,
        available: true,
        accountId: 'primary',
        registered: true,
        jid: '6281234567890@s.whatsapp.net',
        contactName: null,
        pushName: 'Rina',
        verifiedName: null,
        profilePicUrl: null,
        about: null,
        aboutSetAt: null,
        isBusiness: false,
        businessProfile: null,
      },
      external: null,
      tags: [],
    });
    expect(disp).toBe('Rina');

    const osint = buildOsintLinks(normalizePhoneInput('0812-3456-7890'));
    expect(osint.length).toBeGreaterThanOrEqual(4);
    expect(osint.some((l) => l.url.includes('wa.me/6281234567890'))).toBe(true);

    // Built-in Indonesian official directory + short hotlines + WA bio extraction
    const haloBcaHotline = normalizePhoneInput('1500888');
    expect(haloBcaHotline.valid).toBe(true);
    expect(haloBcaHotline.normalizedPhone).toBe('621500888');
    const dirTags = buildAutoTags({
      normalizedPhone: '628111500998',
      whatsapp: {
        checked: true,
        available: true,
        accountId: 'primary',
        registered: true,
        jid: '628111500998@s.whatsapp.net',
        profilePicUrl: null,
        about: 'Follow @mybrand_id https://shop.example.co.id',
        aboutSetAt: null,
        isBusiness: true,
        businessProfile: null,
      },
    });
    expect(dirTags.some((t) => t.label.includes('Halo BCA'))).toBe(true);
    expect(dirTags.some((t) => t.label === '@mybrand_id')).toBe(true);
    expect(dirTags.some((t) => t.label === 'shop.example.co.id')).toBe(true);
  });
});

describe('Phone Lookup HTTP API & SQLite Persistence', () => {
  let baseUrl = '';
  let closeServer: () => Promise<void>;

  beforeAll(async () => {
    const ctx = createApp({ dbPath: ':memory:', startLoops: false, serveGui: false });
    const server = ctx.app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
    closeServer = async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      ctx.db.close();
    };
  });

  afterAll(async () => {
    await closeServer?.();
  });

  it('performs phone lookup, saves tags, updates risk score, records history, and deletes tags', async () => {
    const lookupRes = await fetch(`${baseUrl}/api/phone-lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '0812-3456-7890' }),
    });
    expect(lookupRes.status).toBe(200);
    const data = (await lookupRes.json()) as {
      normalizedPhone: string;
      carrier: { brand: string };
      tags: unknown[];
    };
    expect(data.normalizedPhone).toBe('6281234567890');
    expect(data.carrier.brand).toBe('Telkomsel');
    expect(data.tags).toHaveLength(0);

    // Add a scam tag
    const addTagRes = await fetch(`${baseUrl}/api/phone-lookup/tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '081234567890',
        label: 'Penipu Pinjol',
        category: 'scam',
        note: 'Spam telepon malam hari',
      }),
    });
    expect(addTagRes.status).toBe(201);
    const added = (await addTagRes.json()) as { tag: { id: string; label: string } };
    expect(added.tag.label).toBe('Penipu Pinjol');

    // Re-lookup reflects saved tag and danger risk level
    const lookup2 = await fetch(`${baseUrl}/api/phone-lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+62 812 3456 7890' }),
    });
    const data2 = (await lookup2.json()) as {
      risk: { level: string };
      tags: Array<{ id: string; label: string }>;
    };
    expect(data2.tags).toHaveLength(1);
    expect(data2.risk.level).toBe('danger');

    // History lists the checked number with tagCount = 1
    const histRes = await fetch(`${baseUrl}/api/phone-lookup/history`);
    const histData = (await histRes.json()) as {
      history: Array<{ normalizedPhone: string; tagCount: number }>;
    };
    expect(histData.history.some((h) => h.normalizedPhone === '6281234567890' && h.tagCount === 1)).toBe(true);

    // Delete tag cleans up
    const delRes = await fetch(`${baseUrl}/api/phone-lookup/tags/${added.tag.id}`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);
    const delJson = (await delRes.json()) as { deleted: boolean };
    expect(delJson.deleted).toBe(true);

    // Provider config GET & PUT mask secrets properly
    const putCfg = await fetch(`${baseUrl}/api/phone-lookup/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ipqsApiKey: 'test_secret_123456',
        customLookupUrl: 'https://example.com/lookup?phone={{phone}}',
      }),
    });
    expect(putCfg.status).toBe(200);
    const cfgJson = (await putCfg.json()) as {
      ok: boolean;
      config: { hasIpqsKey: boolean; ipqsKeyPreview: string; customLookupUrl: string };
    };
    expect(cfgJson.ok).toBe(true);
    expect(cfgJson.config.hasIpqsKey).toBe(true);
    expect(cfgJson.config.ipqsKeyPreview).not.toBe('test_secret_123456');
    expect(cfgJson.config.customLookupUrl).toBe('https://example.com/lookup?phone={{phone}}');
  });
});
