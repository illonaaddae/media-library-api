// Unit test: mediaService with the repository mocked via jest.mock() — this is
// what makes these UNIT tests: no database is touched, only the service logic.
import zlib from 'zlib';
import sharp from 'sharp';
import mediaService, { MAX_THUMBNAIL_INPUT_PIXELS } from '../../services/mediaService';
import mediaRepository from '../../repositories/mediaRepository';
import { saveFile } from '../../services/storage';
import AppError from '../../utils/AppError';
import type { MediaQuery } from '../../schemas/mediaSchemas';

// Replace the repository module with automatic mocks.
jest.mock('../../repositories/mediaRepository');
const repo = mediaRepository as jest.Mocked<typeof mediaRepository>;
jest.mock('../../services/storage');
const saveFileMock = saveFile as jest.MockedFunction<typeof saveFile>;

const baseQuery: MediaQuery = {
  page: 1,
  limit: 10,
  sortBy: 'createdAt',
  order: 'desc',
};

describe('mediaService.listMedia', () => {
  afterEach(() => jest.clearAllMocks());

  it('returns the exact pagination metadata shape with correct totalPages (84/10 -> 9)', async () => {
    const results = [{ _id: 'a' }, { _id: 'b' }] as never;
    repo.findAll.mockResolvedValue(results);
    repo.count.mockResolvedValue(84);

    const out = await mediaService.listMedia(baseQuery);

    expect(out.pagination).toEqual({
      total: 84,
      page: 1,
      limit: 10,
      totalPages: 9, // Math.ceil(84 / 10)
    });
    expect(out.results).toBe(results);
  });

  it('queries the page and the count together (Promise.all path)', async () => {
    repo.findAll.mockResolvedValue([] as never);
    repo.count.mockResolvedValue(0);

    const out = await mediaService.listMedia(baseQuery);

    expect(repo.findAll).toHaveBeenCalledTimes(1);
    expect(repo.count).toHaveBeenCalledTimes(1);
    // 0 results -> Math.ceil(0 / 10) === 0 in our implementation.
    expect(out.pagination).toEqual({
      total: 0,
      page: 1,
      limit: 10,
      totalPages: 0,
    });
  });
});

describe('mediaService.getMediaById', () => {
  afterEach(() => jest.clearAllMocks());

  it('throws a 404 AppError when the record is absent', async () => {
    repo.findById.mockResolvedValue(null);

    await expect(mediaService.getMediaById('653d1f2a4b1c2d3e4f5a6b7c')).rejects.toBeInstanceOf(
      AppError
    );
    await expect(
      mediaService.getMediaById('653d1f2a4b1c2d3e4f5a6b7c')
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('mediaService thumbnail generation', () => {
  const metadata = { title: 't', category: 'image' as const, tags: [] };

  // Build a valid PNG, then rewrite its IHDR to declare huge dimensions. Only
  // the header changes, so the payload stays tiny — a decompression bomb shape.
  async function pngDeclaring(width: number, height: number): Promise<Buffer> {
    const png = await sharp({
      create: { width: 1, height: 1, channels: 3, background: '#000' },
    })
      .png()
      .toBuffer();
    // Signature (8) + length (4) + "IHDR" (4) -> width at 16, height at 20.
    png.writeUInt32BE(width, 16);
    png.writeUInt32BE(height, 20);
    png.writeUInt32BE(zlib.crc32(png.subarray(12, 29)), 29);
    return png;
  }

  beforeEach(() => {
    saveFileMock.mockImplementation(async (_buf, name, _mime, subdir = '') =>
      subdir ? `/uploads/${subdir}/${name}` : `/uploads/${name}`
    );
    repo.create.mockImplementation(async (doc) => doc as never);
    repo.insertMany.mockImplementation(async (docs) => docs as never);
  });
  afterEach(() => jest.clearAllMocks());

  it('generates a thumbnail for a normal image', async () => {
    const buffer = await sharp({
      create: { width: 400, height: 300, channels: 3, background: '#fff' },
    })
      .png()
      .toBuffer();

    const out = await mediaService.createMedia(
      { buffer, originalName: 'ok.png', mimeType: 'image/png', fileSize: buffer.length },
      metadata
    );

    expect(out.thumbnailPath).toBe('/uploads/thumbnails/ok.png');
  });

  it('skips the thumbnail for an image declaring more pixels than the limit', async () => {
    const buffer = await pngDeclaring(20000, 20000);
    expect(20000 * 20000).toBeGreaterThan(MAX_THUMBNAIL_INPUT_PIXELS);

    const out = await mediaService.createMedia(
      { buffer, originalName: 'bomb.png', mimeType: 'image/png', fileSize: buffer.length },
      metadata
    );

    expect(out.thumbnailPath).toBeNull();
    expect(out.filePath).toBe('/uploads/bomb.png');
    expect(saveFileMock).toHaveBeenCalledTimes(1); // original only, no thumbnail
  });

  it('stores bulk files one at a time', async () => {
    let active = 0;
    let maxActive = 0;
    saveFileMock.mockImplementation(async (_buf, name) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return `/uploads/${name}`;
    });
    const files = ['a.pdf', 'b.pdf', 'c.pdf'].map((name) => ({
      buffer: Buffer.from('%PDF-1.4\n'), // real PDF magic bytes pass type checks
      originalName: name,
      mimeType: 'application/pdf',
      fileSize: 9,
    }));

    const out = await mediaService.createManyMedia(files, metadata);

    expect(out).toHaveLength(3);
    expect(maxActive).toBe(1);
  });
});
