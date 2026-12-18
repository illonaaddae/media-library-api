// Integration tests: the five media endpoints over the real HTTP + Mongoose
// stack (Supertest on the exported app, mongodb-memory-server from setup.ts).
// Uploads land in the test UPLOAD_DIR and are cleaned up in afterAll.
import path from 'path';
import fs from 'fs';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../../app';
import Media from '../../models/Media';
import jwt from 'jsonwebtoken';
import config from '../../config/env';
import { UPLOAD_RATE_LIMIT } from '../../middlewares/rateLimit';

const JPEG = path.join(__dirname, '../fixtures/pixel.jpg');
const TXT = path.join(__dirname, '../fixtures/note.txt');
// Minimal ISO-BMFF header: a real mp4 starts with an `ftyp` box.
const MP4 = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypisom', 'latin1'),
  Buffer.alloc(12),
]);
const HTML = Buffer.from('<html><script>alert(document.domain)</script></html>');

// Authorization header for protected (write/restore/includeDeleted) routes.
const token = jwt.sign({}, config.jwtSecret as string, { algorithm: 'HS256', subject: 'test' });
const AUTH = { Authorization: `Bearer ${token}` };

// Seed a media record directly (bypassing upload) with all required fields.
async function seedMedia(overrides: Record<string, unknown> = {}) {
  return Media.create({
    title: 'seed',
    category: 'image',
    filePath: 'uploads_test/seed.jpg',
    originalName: 'seed.jpg',
    mimeType: 'image/jpeg',
    fileSize: 123,
    ...overrides,
  });
}

afterAll(() => {
  // Uploaded files/thumbnails go to a temp dir — remove it after the suite.
  fs.rmSync(config.uploadDir, { recursive: true, force: true });
});

describe('POST /media', () => {
  it('201 creates a record from a valid upload', async () => {
    const res = await request(app)
      .post('/media')
      .set(AUTH)
      .field('title', 'Sunset')
      .field('category', 'image')
      .attach('file', JPEG);

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('success');
    expect(res.body.data).toMatchObject({
      title: 'Sunset',
      category: 'image',
      originalName: 'pixel.jpg',
      mimeType: 'image/jpeg',
    });
    expect(res.body.data._id).toBeDefined();
  });

  it('400 when title is missing — details names the field', async () => {
    const res = await request(app)
      .post('/media')
      .set(AUTH)
      .field('category', 'image')
      .attach('file', JPEG);

    expect(res.status).toBe(400);
    expect(res.body.status).toBe('error');
    expect(res.body.details.map((detail: { field: string }) => detail.field)).toContain('title');
  });

  it('400 on an unsupported file type', async () => {
    const res = await request(app)
      .post('/media')
      .set(AUTH)
      .field('title', 'A doc')
      .field('category', 'document')
      .attach('file', TXT);

    expect(res.status).toBe(400);
    expect(res.body.status).toBe('error');
    expect(res.body.message).toMatch(/unsupported file type/i);
  });

  it('201 accepts a video file (video/mp4)', async () => {
    const res = await request(app)
      .post('/media')
      .set(AUTH)
      .field('title', 'Demo clip')
      .field('category', 'video')
      .attach('file', MP4, { filename: 'clip.mp4', contentType: 'video/mp4' });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('success');
    expect(res.body.data.category).toBe('video');
    expect(res.body.data.mimeType).toBe('video/mp4');
    // No thumbnail is generated for non-image types.
    expect(res.body.data.thumbnailPath).toBeNull();
  });
});

describe('POST /media file type verification', () => {
  it('400 when HTML is labelled image/png', async () => {
    const res = await request(app)
      .post('/media')
      .set(AUTH)
      .field('title', 'Not an image')
      .field('category', 'image')
      .attach('file', HTML, { filename: 'evil.html', contentType: 'image/png' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/unsupported file type/i);
  });

  it('400 when the bytes disagree with the claimed type', async () => {
    const res = await request(app)
      .post('/media')
      .set(AUTH)
      .field('title', 'Mislabelled')
      .field('category', 'document')
      .attach('file', JPEG, { filename: 'doc.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(400);
  });

  it('400 on bulk upload when any file fails verification, storing none', async () => {
    const before = await Media.countDocuments();
    const res = await request(app)
      .post('/media/bulk')
      .set(AUTH)
      .field('title', 'Batch')
      .field('category', 'image')
      .attach('files', JPEG)
      .attach('files', HTML, { filename: 'evil.html', contentType: 'image/jpeg' });

    expect(res.status).toBe(400);
    expect(await Media.countDocuments()).toBe(before);
  });

  it('stores the file with an extension from the verified type, not the client name', async () => {
    const res = await request(app)
      .post('/media')
      .set(AUTH)
      .field('title', 'Renamed')
      .field('category', 'image')
      .attach('file', JPEG, { filename: 'photo.html', contentType: 'image/jpeg' });

    expect(res.status).toBe(201);
    expect(res.body.data.filePath).toMatch(/-photo\.jpg$/);
    expect(res.body.data.filePath).not.toMatch(/\.html/);
  });
});

describe('GET /uploads', () => {
  it('serves images inline with nosniff', async () => {
    const upload = await request(app)
      .post('/media')
      .set(AUTH)
      .field('title', 'Inline')
      .field('category', 'image')
      .attach('file', JPEG);

    const res = await request(app).get(upload.body.data.filePath);

    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-disposition']).toBeUndefined();
  });

  it('serves non-image files as attachments with nosniff', async () => {
    fs.mkdirSync(config.uploadDir, { recursive: true });
    fs.writeFileSync(path.join(config.uploadDir, 'legacy.html'), HTML);

    const res = await request(app).get('/uploads/legacy.html');

    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-disposition']).toBe('attachment');
  });
});

describe('GET /media', () => {
  it('returns arithmetically-correct pagination metadata after seeding', async () => {
    // Seed 12 records; page size 5 -> 3 pages.
    await Promise.all(
      Array.from({ length: 12 }, (_, index) => seedMedia({ title: `item-${index}` }))
    );

    const res = await request(app).get('/media').query({ page: 1, limit: 5 });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.data.pagination).toEqual({
      total: 12,
      page: 1,
      limit: 5,
      totalPages: 3, // Math.ceil(12 / 5)
    });
    expect(res.body.data.results).toHaveLength(5);
  });

  it('filters by category', async () => {
    await seedMedia({ title: 'a', category: 'image' });
    await seedMedia({ title: 'b', category: 'document' });
    await seedMedia({ title: 'c', category: 'document' });

    const res = await request(app).get('/media').query({ category: 'document' });

    expect(res.status).toBe(200);
    expect(res.body.data.pagination.total).toBe(2);
    expect(
      res.body.data.results.every((item: { category: string }) => item.category === 'document')
    ).toBe(true);
  });

  it('matches title with ?search', async () => {
    await seedMedia({ title: 'apple' });
    await seedMedia({ title: 'banana' });

    const res = await request(app).get('/media').query({ search: 'apple' });

    expect(res.status).toBe(200);
    expect(res.body.data.pagination.total).toBe(1);
    expect(res.body.data.results[0].title).toBe('apple');
  });
});

describe('GET /media/:id', () => {
  it('200 for an existing record', async () => {
    const doc = await seedMedia({ title: 'findme' });

    const res = await request(app).get(`/media/${doc._id}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.data._id).toBe(String(doc._id));
  });

  it('404 for a valid but absent id', async () => {
    const absent = new mongoose.Types.ObjectId().toString();

    const res = await request(app).get(`/media/${absent}`);

    expect(res.status).toBe(404);
    expect(res.body.status).toBe('error');
    expect(res.body.message).toBeDefined();
  });

  it('400 for a malformed id', async () => {
    const res = await request(app).get('/media/not-a-valid-id');

    expect(res.status).toBe(400);
    expect(res.body.status).toBe('error');
  });
});

describe('PUT /media/:id', () => {
  it('200 on a valid update', async () => {
    const doc = await seedMedia({ title: 'old' });

    const res = await request(app).put(`/media/${doc._id}`).set(AUTH).send({ title: 'new' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.data.title).toBe('new');
  });

  it('400 on an invalid (empty) body', async () => {
    const doc = await seedMedia();

    const res = await request(app).put(`/media/${doc._id}`).set(AUTH).send({});

    expect(res.status).toBe(400);
    expect(res.body.status).toBe('error');
  });
});

describe('DELETE /media/:id', () => {
  it('200 on a successful delete', async () => {
    const doc = await seedMedia();

    const res = await request(app).delete(`/media/${doc._id}`).set(AUTH);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.data.deleted).toBe(String(doc._id));
  });

  it('404 when deleting an absent id', async () => {
    const absent = new mongoose.Types.ObjectId().toString();

    const res = await request(app).delete(`/media/${absent}`).set(AUTH);

    expect(res.status).toBe(404);
    expect(res.body.status).toBe('error');
  });
});

describe('soft delete + restore', () => {
  it('soft-deletes then restores a record', async () => {
    const doc = await seedMedia();

    const del = await request(app).delete(`/media/${doc._id}`).set(AUTH).query({ soft: 'true' });
    expect(del.status).toBe(200);
    expect(del.body.data.soft).toBe(true);

    const restore = await request(app).post(`/media/${doc._id}/restore`).set(AUTH);
    expect(restore.status).toBe(200);
    expect(restore.body.status).toBe('success');
    expect(restore.body.data.deletedAt).toBeNull();
  });
});

describe('POST /media/bulk', () => {
  it('201 creates multiple records sharing metadata', async () => {
    const res = await request(app)
      .post('/media/bulk')
      .set(AUTH)
      .field('title', 'Batch')
      .field('category', 'image')
      .attach('files', JPEG)
      .attach('files', JPEG);

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('success');
    expect(res.body.data).toHaveLength(2);
  });
});

describe('authentication', () => {
  const id = new mongoose.Types.ObjectId().toString();
  const protectedRequests: Array<[string, () => request.Test]> = [
    ['POST /media', () => request(app).post('/media').field('title', 'x').field('category', 'image').attach('file', JPEG)],
    ['POST /media/bulk', () => request(app).post('/media/bulk').field('title', 'x').field('category', 'image').attach('files', JPEG)],
    ['PUT /media/:id', () => request(app).put(`/media/${id}`).send({ title: 'x' })],
    ['PATCH /media/:id', () => request(app).patch(`/media/${id}`).send({ title: 'x' })],
    ['DELETE /media/:id', () => request(app).delete(`/media/${id}`)],
    ['DELETE /media/:id?soft=true', () => request(app).delete(`/media/${id}`).query({ soft: 'true' })],
    ['POST /media/:id/restore', () => request(app).post(`/media/${id}/restore`)],
    ['GET /media?includeDeleted=true', () => request(app).get('/media').query({ includeDeleted: 'true' })],
  ];

  it.each(protectedRequests)('401 for %s without credentials', async (_name, send) => {
    const res = await send();

    expect(res.status).toBe(401);
    expect(res.body.status).toBe('error');
    expect(res.headers['www-authenticate']).toBe('Bearer');
  });

  it.each(protectedRequests)('401 for %s with a token signed by another secret', async (_name, send) => {
    const forged = jwt.sign({}, 'not-the-secret', { algorithm: 'HS256' });

    const res = await send().set('Authorization', `Bearer ${forged}`);

    expect(res.status).toBe(401);
  });

  it('401 for an expired token', async () => {
    const expired = jwt.sign({ exp: Math.floor(Date.now() / 1000) - 60 }, config.jwtSecret as string);

    const res = await request(app).delete(`/media/${id}`).set('Authorization', `Bearer ${expired}`);

    expect(res.status).toBe(401);
  });

  it('401 for an unsigned (alg=none) token', async () => {
    const unsigned = jwt.sign({}, '', { algorithm: 'none' });

    const res = await request(app).delete(`/media/${id}`).set('Authorization', `Bearer ${unsigned}`);

    expect(res.status).toBe(401);
  });

  it('does not store a record for an unauthenticated upload', async () => {
    await request(app).post('/media').field('title', 'x').field('category', 'image').attach('file', JPEG);

    expect(await Media.countDocuments()).toBe(0);
  });

  it('does not delete a record for an unauthenticated request', async () => {
    const doc = await seedMedia();

    await request(app).delete(`/media/${doc._id}`);

    expect(await Media.countDocuments({ _id: doc._id })).toBe(1);
  });

  it('keeps reads public', async () => {
    const doc = await seedMedia();

    expect((await request(app).get('/media')).status).toBe(200);
    expect((await request(app).get(`/media/${doc._id}`)).status).toBe(200);
  });

  it('lists soft-deleted records with ?includeDeleted=true and a valid token', async () => {
    await seedMedia({ title: 'gone', deletedAt: new Date() });

    const res = await request(app).get('/media').query({ includeDeleted: 'true' }).set(AUTH);

    expect(res.status).toBe(200);
    expect(res.body.data.pagination.total).toBe(1);
  });
});

describe('unknown route', () => {
  it('404 with the error envelope', async () => {
    const res = await request(app).get('/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body.status).toBe('error');
    expect(res.body.message).toMatch(/not found/i);
  });
});

// Keep last: it exhausts the upload limiter for the rest of this file.
describe('upload rate limiting', () => {
  it('429 with the error envelope once a client exceeds the upload limit', async () => {
    // Earlier uploads in this file already count, so send until rejected; the
    // limiter must kick in within one window's allowance.
    // The limiter runs after requireAuth, so only signed-in uploads count.
    let res = await request(app).post('/media').set(AUTH);
    for (let i = 0; i < UPLOAD_RATE_LIMIT.limit && res.status !== 429; i += 1) {
      res = await request(app).post('/media/bulk').set(AUTH);
    }

    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      status: 'error',
      message: 'Too many upload requests, please try again later',
    });
  });
});
