import React from 'react';
import { OffthreadVideo, Video, getRemotionEnvironment } from 'remotion';

export const PreviewSafeVideo: React.FC<{
  src: string;
  objectFit: 'contain' | 'cover';
  background?: string;
}> = ({ src, objectFit, background }) => {
  const isRendering = typeof getRemotionEnvironment === 'function' ? Boolean(getRemotionEnvironment()?.isRendering) : true;
  const style: React.CSSProperties = { width: '100%', height: '100%', objectFit, ...(background ? { background } : {}) };
  return isRendering ? <OffthreadVideo src={src} muted style={style} /> : <Video src={src} muted style={style} />;
};
