export type MediaKind = 'image' | 'video' | 'unknown';

export type HitKind = 'png-caBX' | 'jpeg-APP11' | 'mp4-c2pa-uuid' | 'signature';

export interface C2paHit {
  kind: HitKind;
  offset: number;
  size: number;
  label: string;
}

export interface FileReport {
  id: string;
  file: File;
  kind: MediaKind;
  hasC2pa: boolean;
  hits: C2paHit[];
  readable: string[];
  output?: Blob;
  outputName?: string;
  status: 'queued' | 'clean' | 'cleaned' | 'skipped' | 'error';
  error?: string;
}
