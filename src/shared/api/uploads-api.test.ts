import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { postMock } = vi.hoisted(() => ({ postMock: vi.fn() }));
vi.mock('@/core/http/fetch-client.ts', () => ({
  apiClient: { post: postMock },
}));

import { clearAccessToken, setAccessToken } from '@/shared/auth/token.ts';
import { FRONTEND_ERROR_CODES } from '@/shared/errors/frontend-error-codes.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';

import { uploadFile } from './uploads-api.ts';

const PRESIGN = {
  id: 'upl_x',
  upload_url: 'https://storage.example.test/pending/organization-logos/org_a/abc.png',
  key: 'organization-logos/org_a/abc.png',
  upload_method: 'PUT' as const,
};

function logoFile(name = 'logo.png') {
  return new File(['bytes'], name, { type: 'image/png' });
}

/** How the fake storage host answers the next write. */
interface StorageReply {
  status?: number;
  /** Bytes reported through `upload` progress events, out of 100, before the answer. */
  progress?: number[];
  /** The connection drops instead of answering — or never answers at all (`hang`). */
  outcome?: 'error' | 'abort' | 'hang';
  /** Runs just before the answer — a workspace switch landing while the bytes moved. */
  beforeAnswer?: () => void;
}

/** Every write the fake storage host received, oldest first. */
let storageWrites: FakeStorageRequest[] = [];
/** The answer the next write gets. */
let nextReply: StorageReply = {};

/**
 * Stands in for `XMLHttpRequest` — jsdom's real one would try the network. It records what the
 * client sent and answers on a later microtask, the way a browser does.
 */
class FakeStorageRequest {
  method = '';
  url = '';
  body: unknown = null;
  status = 0;
  withCredentials = false;
  /** `abort()` was called — the caller let the upload go. */
  aborted = false;
  readonly headers: Record<string, string> = {};
  readonly upload = new EventTarget();
  private readonly events = new EventTarget();

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }

  addEventListener(type: string, listener: EventListener) {
    this.events.addEventListener(type, listener);
  }

  abort() {
    this.aborted = true;
    this.events.dispatchEvent(new Event('abort'));
    this.events.dispatchEvent(new Event('loadend'));
  }

  send(body: unknown) {
    this.body = body;
    storageWrites.push(this);
    const reply = nextReply;
    queueMicrotask(() => {
      if (this.aborted || reply.outcome === 'hang') return;
      for (const loaded of reply.progress ?? []) {
        this.upload.dispatchEvent(
          new ProgressEvent('progress', { lengthComputable: true, loaded, total: 100 }),
        );
      }
      reply.beforeAnswer?.();
      if (reply.outcome) {
        this.events.dispatchEvent(new Event(reply.outcome));
      } else {
        this.status = reply.status ?? 200;
        this.events.dispatchEvent(new Event('load'));
      }
      this.events.dispatchEvent(new Event('loadend'));
    });
  }
}

function storageWrite(): FakeStorageRequest {
  const [write] = storageWrites;
  if (!write) throw new Error('nothing was written to storage');
  return write;
}

function confirmsAs(status: string) {
  postMock
    .mockResolvedValueOnce({ data: PRESIGN })
    .mockResolvedValueOnce({ data: { id: 'upl_x', status } });
}

beforeEach(() => {
  vi.resetAllMocks();
  storageWrites = [];
  nextReply = {};
  vi.stubGlobal('XMLHttpRequest', FakeStorageRequest);
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearAccessToken();
});

/** An access token scoped to one organization (its `org` claim). */
function tokenFor(organization: string): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/={1,2}$/, '');
  return `${encode({ alg: 'HS256' })}.${encode({ sub: 'usr_1', org: organization, exp: 9999999999 })}.c2ln`;
}

describe('uploadFile', () => {
  it('presigns, writes the bytes to storage, confirms, and returns the FINAL key', async () => {
    confirmsAs('UPLOADED');

    const result = await uploadFile({
      file: logoFile(),
      purpose: 'organization-logo',
      organizationId: 'org_a',
    });

    expect(postMock).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('/uploads'),
      expect.objectContaining({
        purpose: 'organization-logo',
        for: 'organization',
        organization_id: 'org_a',
        content_type: 'image/png',
        file_name: 'logo.png',
      }),
      { signal: undefined },
    );
    expect(storageWrite()).toMatchObject({ method: 'PUT', url: PRESIGN.upload_url });
    expect(storageWrite().headers).toEqual({ 'Content-Type': 'image/png' });
    expect(postMock).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('/uploads/upl_x/confirm'),
      {},
      { signal: undefined },
    );
    // The attach routes want the promoted key, never the `pending/` path the presigned URL
    // points at — handing them the latter is a 400.
    expect(result.key).toBe('organization-logos/org_a/abc.png');
    expect(result.key.startsWith('pending/')).toBe(false);
  });

  // The bearer token must never reach the storage origin — `apiClient` refuses to attach it
  // there, which is exactly why this one call is a raw request instead.
  it('sends no credential of ours to the storage origin', async () => {
    confirmsAs('UPLOADED');

    await uploadFile({
      file: logoFile(),
      purpose: 'organization-logo',
      organizationId: 'org_a',
    });

    const headerNames = Object.keys(storageWrite().headers).map((name) =>
      name.toLowerCase(),
    );
    expect(headerNames).not.toContain('authorization');
    expect(storageWrite().withCredentials).toBe(false);
  });

  it('throws when storage rejects the write, so nothing is attached', async () => {
    postMock.mockResolvedValueOnce({ data: PRESIGN });
    nextReply = { status: 403 };

    await expect(
      uploadFile({
        file: logoFile(),
        purpose: 'organization-logo',
        organizationId: 'org_a',
      }),
    ).rejects.toMatchObject({ code: 'UPLOAD_STORAGE_REJECTED', statusCode: 403 });
    // Confirm is never reached.
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  // A write that never answers — the connection dropped, or the bucket's CORS refused this
  // origin (the page cannot tell them apart) — is the upload's own failure, said in words; it
  // used to surface as the raw English "Network request failed".
  it('rejects as unreachable when the write never answers', async () => {
    postMock.mockResolvedValueOnce({ data: PRESIGN });
    nextReply = { outcome: 'error' };

    await expect(
      uploadFile({
        file: logoFile(),
        purpose: 'organization-logo',
        organizationId: 'org_a',
      }),
    ).rejects.toMatchObject({ code: 'UPLOAD_STORAGE_UNREACHABLE', statusCode: 0 });
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  // The PUT URL signs the server-side-encryption header; a PUT that leaves it out is refused
  // with SignatureDoesNotMatch, so the client sends exactly what the presign lists.
  it('sends the headers a PUT presign lists', async () => {
    postMock
      .mockResolvedValueOnce({
        data: {
          ...PRESIGN,
          headers: {
            'content-type': 'image/png',
            'x-amz-server-side-encryption': 'AES256',
          },
        },
      })
      .mockResolvedValueOnce({ data: { id: 'upl_x', status: 'UPLOADED' } });

    await uploadFile({
      file: logoFile(),
      purpose: 'organization-logo',
      organizationId: 'org_a',
    });

    expect(storageWrite().headers).toEqual({
      'content-type': 'image/png',
      'x-amz-server-side-encryption': 'AES256',
    });
    expect(storageWrite().withCredentials).toBe(false);
  });

  it('rejects as aborted when the write is cancelled', async () => {
    postMock.mockResolvedValueOnce({ data: PRESIGN });
    nextReply = { outcome: 'abort' };

    await expect(
      uploadFile({
        file: logoFile(),
        purpose: 'organization-logo',
        organizationId: 'org_a',
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('cancels with the caller’s signal: the presign and confirm carry it, the XHR is aborted (G-4)', async () => {
    postMock.mockResolvedValueOnce({ data: PRESIGN });
    nextReply = { outcome: 'hang' };
    const controller = new AbortController();

    const upload = uploadFile({
      file: logoFile(),
      purpose: 'organization-logo',
      organizationId: 'org_a',
      signal: controller.signal,
    }).catch((error: unknown) => error);
    await vi.waitFor(() => expect(storageWrites).toHaveLength(1));
    controller.abort();

    expect(await upload).toMatchObject({ name: 'AbortError' });
    expect(storageWrite().aborted).toBe(true);
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(postMock.mock.calls[0]?.[2]).toEqual({ signal: controller.signal });
  });

  it('never starts the write for a signal that has already aborted', async () => {
    postMock.mockResolvedValueOnce({ data: PRESIGN });
    const controller = new AbortController();
    controller.abort();

    await expect(
      uploadFile({
        file: logoFile(),
        purpose: 'organization-logo',
        organizationId: 'org_a',
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(storageWrites).toHaveLength(0);
  });

  it('never confirms under another clinic than the one it started under (G-4)', async () => {
    setAccessToken(tokenFor('org_clinicaaaaaaaaaaaaaaaa'));
    postMock.mockResolvedValueOnce({ data: PRESIGN });
    nextReply = {
      // The switch to clinic B lands while the bytes are moving.
      beforeAnswer: () => setAccessToken(tokenFor('org_clinicbbbbbbbbbbbbbbbb')),
    };

    await expect(
      uploadFile({
        file: logoFile(),
        purpose: 'organization-file',
        organizationId: 'org_clinicaaaaaaaaaaaaaaaa',
      }),
    ).rejects.toMatchObject({ code: FRONTEND_ERROR_CODES.WORKSPACE_SWITCHED });
    // Presign only: the confirm would have promoted clinic A's file under clinic B's token.
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('stops when the switch lands during the confirm: the next request would carry its token', async () => {
    setAccessToken(tokenFor('org_clinicaaaaaaaaaaaaaaaa'));
    postMock.mockResolvedValueOnce({ data: PRESIGN }).mockImplementationOnce(async () => {
      setAccessToken(tokenFor('org_clinicbbbbbbbbbbbbbbbb'));
      return { data: { id: PRESIGN.id, status: 'UPLOADED' } };
    });

    await expect(
      uploadFile({
        file: logoFile(),
        purpose: 'organization-file',
        organizationId: 'org_clinicaaaaaaaaaaaaaaaa',
      }),
    ).rejects.toMatchObject({ code: FRONTEND_ERROR_CODES.WORKSPACE_SWITCHED });
  });

  it('throws when confirm comes back as anything other than UPLOADED', async () => {
    confirmsAs('FAILED');

    await expect(
      uploadFile({
        file: logoFile(),
        purpose: 'organization-logo',
        organizationId: 'org_a',
      }),
    ).rejects.toMatchObject({ code: 'UPLOAD_NOT_CONFIRMED' });
  });

  it('refuses a traversing file name before it reaches the API', async () => {
    await expect(
      uploadFile({
        file: logoFile('../../etc/passwd.png'),
        purpose: 'organization-logo',
        organizationId: 'org_a',
      }),
    ).rejects.toMatchObject({ code: 'UPLOAD_INVALID_FILE_NAME' });
    expect(postMock).not.toHaveBeenCalled();
  });

  // Bug 67: clinozy-be names the field it refused; the file is refused in our own words, so the
  // tray and Settings read the same in every language.
  describe('a refused file says why', () => {
    const validation = (field: string) =>
      new HttpError('Bad request', 400, '/uploads', 'POST', {
        error: { type: 'validation_error', errors: [{ field, message: 'In English' }] },
      });
    const sized = (size: number) => {
      const file = new File(['x'], 'face.jpg', { type: 'image/jpeg' });
      Object.defineProperty(file, 'size', { value: size });
      return file;
    };
    const send = (file: File) =>
      uploadFile({ file, purpose: 'organization-file', organizationId: 'org_a' });

    it.each([
      ['file_name', 2048, 'UPLOAD_NAME_ENDING'],
      ['content_type', 2048, 'UPLOAD_TYPE_NOT_ALLOWED'],
      ['body.content_type', 2048, 'UPLOAD_TYPE_NOT_ALLOWED'],
      ['file_size', 0, 'UPLOAD_EMPTY'],
      ['file_size', 11 * 1024 * 1024, 'UPLOAD_TOO_LARGE'],
      ['body.file_size', 11 * 1024 * 1024, 'UPLOAD_TOO_LARGE'],
      // The server's cap on uploads under way is refused on the same field.
      ['file_size', 2048, 'UPLOAD_TOO_MANY_WAITING'],
    ])('%s of a %i-byte file → %s', async (field, size, code) => {
      postMock.mockRejectedValueOnce(validation(field));
      await expect(send(sized(size))).rejects.toMatchObject({ code });
      expect(storageWrites).toHaveLength(0);
    });

    it('a text file named .jpg is refused at the confirm for what is in it', async () => {
      postMock
        .mockResolvedValueOnce({ data: PRESIGN })
        .mockRejectedValueOnce(validation('file'));
      await expect(send(sized(2048))).rejects.toMatchObject({
        code: 'UPLOAD_CONTENT_MISMATCH',
      });
    });

    it.each([
      ['no longer waiting', validation('status')],
      ['gone', new HttpError('x', 404, '/uploads/upl_x/confirm', 'POST')],
      ['changed meanwhile', new HttpError('x', 409, '/uploads/upl_x/confirm', 'POST')],
    ])('an upload %s at the confirm can be sent again', async (_name, error) => {
      postMock.mockResolvedValueOnce({ data: PRESIGN }).mockRejectedValueOnce(error);
      await expect(send(sized(2048))).rejects.toMatchObject({
        code: 'UPLOAD_NOT_CONFIRMED',
      });
    });

    it.each([0, 401, 403, 429, 503])('keeps a %i as it came', async (status) => {
      const error = new HttpError('x', status, '/uploads', 'POST');
      postMock.mockRejectedValueOnce(error);
      await expect(send(sized(2048))).rejects.toBe(error);
      postMock.mockResolvedValueOnce({ data: PRESIGN }).mockRejectedValueOnce(error);
      await expect(send(sized(2048))).rejects.toBe(error);
    });

    it('a second try after a failed confirm starts a new upload, never confirms the old one', async () => {
      const second = {
        ...PRESIGN,
        id: 'upl_second',
        key: 'organization-files/second.jpg',
      };
      postMock
        .mockResolvedValueOnce({ data: PRESIGN })
        .mockRejectedValueOnce(validation('status'))
        .mockResolvedValueOnce({ data: second })
        .mockResolvedValueOnce({ data: { id: second.id, status: 'UPLOADED' } });
      await expect(send(sized(2048))).rejects.toMatchObject({
        code: 'UPLOAD_NOT_CONFIRMED',
      });
      await expect(send(sized(2048))).resolves.toEqual({ key: second.key });
      const paths = postMock.mock.calls.map(([path]) =>
        String(path).replace(/^.*\/uploads/, ''),
      );
      expect(paths).toEqual(['', '/upl_x/confirm', '', '/upl_second/confirm']);
      expect(storageWrites).toHaveLength(2);
    });

    it('sends a Windows .jfif photo as the JPG it is', async () => {
      confirmsAs('UPLOADED');
      await send(new File(['x'], 'WhatsApp face.jfif', { type: 'image/jpeg' }));
      expect(postMock.mock.calls[0]?.[1]).toMatchObject({
        file_name: 'WhatsApp face.jfif',
        content_type: 'image/jpeg',
      });
    });
  });

  // S3 browser POST uploads take the policy fields as a multipart form, and the file MUST be
  // appended last — anything after it is ignored by S3.
  it('submits a multipart form when the presign asks for POST', async () => {
    postMock
      .mockResolvedValueOnce({
        data: {
          ...PRESIGN,
          upload_method: 'POST',
          fields: {
            key: 'organization-logos/org_a/abc.png',
            policy: 'p',
            signature: 's',
          },
        },
      })
      .mockResolvedValueOnce({ data: { id: 'upl_x', status: 'UPLOADED' } });

    await uploadFile({
      file: logoFile(),
      purpose: 'organization-logo',
      organizationId: 'org_a',
    });

    expect(storageWrite().method).toBe('POST');
    // The browser writes the multipart boundary itself; a hand-set Content-Type would lose it.
    expect(storageWrite().headers).toEqual({});
    const form = storageWrite().body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('policy')).toBe('p');
    expect(form.get('signature')).toBe('s');
    expect([...form.keys()].at(-1)).toBe('file');
  });

  it('omits organization_id for a user-scoped upload', async () => {
    postMock
      .mockResolvedValueOnce({
        data: { ...PRESIGN, key: 'avatars/usr_a/abc.png' },
      })
      .mockResolvedValueOnce({ data: { id: 'upl_x', status: 'UPLOADED' } });

    await uploadFile({ file: logoFile(), purpose: 'avatar' });

    const [, body] = postMock.mock.calls[0] as [string, Record<string, unknown>];
    expect(body.for).toBe('user');
    expect(body).not.toHaveProperty('organization_id');
  });

  // A clinic's photos, reports and bills belong to the organization, not to whoever uploaded
  // them — clinozy-be refuses `organization-file` with `for: user`.
  it('scopes an organization file to the organization', async () => {
    confirmsAs('UPLOADED');

    await uploadFile({
      file: new File(['%PDF'], 'report.pdf', { type: 'application/pdf' }),
      purpose: 'organization-file',
      organizationId: 'org_a',
    });

    expect(postMock).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('/uploads'),
      expect.objectContaining({
        purpose: 'organization-file',
        for: 'organization',
        organization_id: 'org_a',
        content_type: 'application/pdf',
      }),
      { signal: undefined },
    );
  });

  it('reports the storage write’s progress as a fraction', async () => {
    confirmsAs('UPLOADED');
    nextReply = { progress: [25, 75, 100] };
    const onProgress = vi.fn();

    await uploadFile({
      file: logoFile(),
      purpose: 'organization-file',
      organizationId: 'org_a',
      onProgress,
    });

    expect(onProgress.mock.calls).toEqual([[0.25], [0.75], [1]]);
  });
});
