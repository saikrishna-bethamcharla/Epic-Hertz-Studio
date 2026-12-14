const MAX_PROXY_EDGE = 720;
const AUDIO_BITRATE = 64_000;

export async function createCloudProxy(
  file: File,
  uploadLimit: number,
  onProgress: (percent: number) => void,
): Promise<File> {
  const {
    Input,
    BlobSource,
    ALL_FORMATS,
    Output,
    BufferTarget,
    Mp4OutputFormat,
    WebMOutputFormat,
    Conversion,
    canEncodeVideo,
    canEncodeAudio,
  } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video)
      throw new Error('This file has no video track. Keep it local or compress the source.');
    const audio = await input.getPrimaryAudioTrack();
    const tracks = audio ? [video, audio] : [video];
    const [duration, sourceWidth, sourceHeight] = await Promise.all([
      input.computeDuration(tracks),
      video.getDisplayWidth(),
      video.getDisplayHeight(),
    ]);
    if (!Number.isFinite(duration) || duration <= 0 || !sourceWidth || !sourceHeight) {
      throw new Error('Could not read the source video for cloud proxy creation.');
    }
    const bitrate = Math.min(
      1_800_000,
      Math.floor((uploadLimit * 8 * 0.78) / duration) - (audio ? AUDIO_BITRATE : 0),
    );
    if (bitrate < 100_000)
      throw new Error(
        'This video is too long for a usable 50 MB proxy. Keep editing the local original.',
      );
    const scale = Math.min(1, MAX_PROXY_EDGE / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(2, Math.round((sourceWidth * scale) / 2) * 2);
    const height = Math.max(2, Math.round((sourceHeight * scale) / 2) * 2);
    const mp4 =
      (await canEncodeVideo('avc', { width, height, bitrate })) &&
      (!audio || (await canEncodeAudio('aac', { bitrate: AUDIO_BITRATE })));
    if (
      !mp4 &&
      (!(await canEncodeVideo('vp9', { width, height, bitrate })) ||
        (audio && !(await canEncodeAudio('opus', { bitrate: AUDIO_BITRATE }))))
    ) {
      throw new Error(
        'This browser cannot encode a cloud preview. Keep editing the local original.',
      );
    }
    const format = mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat();
    const target = new BufferTarget();
    const conversion = await Conversion.init({
      input,
      output: new Output({ format, target }),
      tracks: 'primary',
      video: {
        codec: mp4 ? 'avc' : 'vp9',
        bitrate,
        width,
        height,
        fit: 'contain',
        frameRate: 30,
        forceTranscode: true,
      },
      audio: { codec: mp4 ? 'aac' : 'opus', bitrate: AUDIO_BITRATE, forceTranscode: true },
    });
    if (
      !conversion.isValid ||
      conversion.discardedTracks.some(({ track }) => track === video || track === audio)
    ) {
      throw new Error(
        'This browser cannot create a playable proxy from the source. Keep editing the local original.',
      );
    }
    conversion.onProgress = (progress) => onProgress(Math.round(progress * 100));
    await conversion.execute();

    if (!target.buffer || target.buffer.byteLength > uploadLimit) {
      throw new Error('The compressed copy still exceeds 50 MB. Keep editing the local original.');
    }
    const proxy = new File(
      [target.buffer],
      file.name.replace(/\.[^.]+$/, '') + (mp4 ? ' (cloud proxy).mp4' : ' (cloud proxy).webm'),
      { type: mp4 ? 'video/mp4' : 'video/webm' },
    );
    const output = new Input({ source: new BlobSource(proxy), formats: ALL_FORMATS });
    try {
      const proxyDuration = await output.computeDuration();
      if (!Number.isFinite(proxyDuration) || Math.abs(proxyDuration - duration) > 0.15) {
        throw new Error(
          'The proxy duration differs from the original. The video was kept local to preserve caption timing.',
        );
      }
    } finally {
      output.dispose();
    }
    return proxy;
  } finally {
    input.dispose();
  }
}
