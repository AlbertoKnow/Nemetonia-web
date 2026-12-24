// The few GitHub API calls the panel makes, straight from the browser.
const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const EXPLAIN = {
  401: 'GitHub no acepta la clave. Puede haber vencido.',
  403: 'La clave no tiene permiso para esto, o GitHub pidió esperar unos minutos.',
  404: 'La clave no llega al repositorio del catálogo.',
};

export class GitHub {
  constructor(token, repo, fetcher = (...a) => fetch(...a)) {
    this.token = token;
    this.base = `${API}/repos/${repo}`;
    this.fetch = fetcher;
  }

  async call(path, { method = 'GET', body, raw = false } = {}) {
    let r;
    try {
      r = await this.fetch(this.base + path, {
        method,
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        body: body && JSON.stringify(body),
      });
    } catch {
      throw new GitHubError(0, 'No hay conexión con GitHub.');
    }
    if (!r.ok) throw new GitHubError(r.status, EXPLAIN[r.status] ?? `GitHub respondió con el error ${r.status}.`);
    return raw ? r : r.json();
  }

  async head(branch) {
    return (await this.call(`/git/ref/heads/${branch}`)).object.sha;
  }

  /// Map path → blob sha of a commit.
  async tree(commit) {
    const t = await this.call(`/git/trees/${commit}?recursive=1`);
    if (t.truncated) throw new GitHubError(0, 'GitHub no devolvió la lista completa de archivos.');
    return new Map(t.tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
  }

  async blob(sha) {
    return (await this.call(`/git/blobs/${sha}`, { raw: true })).blob();
  }

  /// One commit on [parent]. [entries]: [{path, text | base64 | null}].
  /// Points [branch] at it and returns its sha.
  async commit({ parent, entries, message, author, branch }) {
    const tree = [];
    for (const { path, text, base64 } of entries) {
      const e = { path, mode: '100644', type: 'blob' };
      if (text !== undefined) e.content = text;
      else e.sha = base64 === undefined ? null : (await this.call('/git/blobs', { method: 'POST', body: { content: base64, encoding: 'base64' } })).sha;
      tree.push(e);
    }
    const root = tree.length
      ? (await this.call('/git/trees', { method: 'POST', body: { base_tree: parent, tree } })).sha
      : (await this.call(`/git/commits/${parent}`)).tree.sha;
    const { sha } = await this.call('/git/commits', { method: 'POST', body: { message, tree: root, parents: [parent], author } });
    try {
      await this.call(`/git/refs/heads/${branch}`, { method: 'PATCH', body: { sha, force: true } });
    } catch (e) {
      if (e.status !== 422 && e.status !== 404) throw e;
      await this.call('/git/refs', { method: 'POST', body: { ref: `refs/heads/${branch}`, sha } });
    }
    return sha;
  }

  /// The outcome of the last publication, or null when there is none yet.
  async result(branch) {
    try {
      return await (await this.call(`/contents/result.json?ref=${branch}`, { raw: true })).json();
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }
}
