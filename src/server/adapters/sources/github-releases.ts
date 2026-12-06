import type {
  GitHubReleasesSourceConfig,
  NormalizedPost,
  SourceRecord,
} from '../../../shared/types.js';
import type { SourceAdapter } from './types.js';

export function cleanGitHubRepo(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) return '';
  return `${parts[0]}/${parts[1]}`;
}

function summarizeReleaseBody(body?: string | null): string {
  if (!body) return '';
  return body
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 1400);
}

export const githubReleasesAdapter: SourceAdapter = {
  type: 'github-releases',
  label: 'GitHub Releases (Gratis)',

  validateConfig(config) {
    const repo = cleanGitHubRepo(String(config.repo ?? ''));
    if (!repo || !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repo)) {
      throw new Error('Format repositori GitHub tidak valid. Contoh: mocasus/relay-hub atau https://github.com/owner/repo');
    }
  },

  async fetchLatest(source: SourceRecord): Promise<NormalizedPost[]> {
    const cfg = source.config as GitHubReleasesSourceConfig;
    const repo = cleanGitHubRepo(cfg.repo ?? '');
    if (!repo) throw new Error('Repositori GitHub belum diisi');

    const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=10`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'RelayHub/2.0 (+https://github.com/mocasus/relay-hub)',
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      throw new Error(`GitHub API ${res.status}: gagal mengambil rilis untuk ${repo}`);
    }

    const releases = (await res.json()) as Array<{
      id: number;
      tag_name?: string;
      name?: string;
      body?: string;
      html_url?: string;
      draft?: boolean;
      prerelease?: boolean;
      published_at?: string;
      created_at?: string;
      author?: { login?: string };
    }>;

    return releases
      .filter((rel) => !rel.draft && (cfg.includePrereleases || !rel.prerelease))
      .map((rel): NormalizedPost => {
        const tag = rel.tag_name || `release-${rel.id}`;
        const title = rel.name?.trim() && rel.name.trim() !== tag ? `${rel.name.trim()} (${tag})` : `${repo} ${tag}`;
        const summary = summarizeReleaseBody(rel.body);
        const text = summary ? `${title}\n\n${summary}` : title;
        const publishedAt = rel.published_at || rel.created_at || new Date().toISOString();

        return {
          externalId: String(rel.id),
          sourceType: 'github-releases',
          authorHandle: rel.author?.login || repo.split('/')[0],
          authorName: repo,
          text,
          url: rel.html_url || `https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`,
          publishedAt,
          media: [],
          metadata: {},
        };
      })
      .sort((a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime());
  },
};
