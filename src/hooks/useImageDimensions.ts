import { useEffect, useMemo, useState } from 'react';
import { Image as RNImage } from 'react-native';

export type ImageCellProps = {
  imageSrc: string;
};

export type ImageContainerProps = Pick<ImageCellProps, 'imageSrc'> & {
  maxWidth?: number;
  maxHeight?: number;
};

type Dimensions = { width: number; height: number };

const MAX_CACHED_DIMENSIONS = 200;
const imageDimensionsCache = new Map<string, Dimensions>();
const inFlightProbes = new Map<string, Promise<Dimensions | null>>();

const remember = (imageSrc: string, dimensions: Dimensions) => {
  imageDimensionsCache.delete(imageSrc);
  imageDimensionsCache.set(imageSrc, dimensions);
  if (imageDimensionsCache.size > MAX_CACHED_DIMENSIONS) {
    // Maps iterate in insertion order, so the first key is the least recently loaded.
    imageDimensionsCache.delete(imageDimensionsCache.keys().next().value as string);
  }
};

// Concurrent consumers of one URI share a single native probe.
export const loadImageDimensions = (imageSrc: string): Promise<Dimensions | null> => {
  const cached = imageDimensionsCache.get(imageSrc);
  if (cached) {
    remember(imageSrc, cached);
    return Promise.resolve(cached);
  }
  const pending = inFlightProbes.get(imageSrc);
  if (pending) return pending;

  const probe = new Promise<Dimensions | null>(resolve => {
    RNImage.getSize(
      imageSrc,
      (width, height) => {
        if (width <= 0 || height <= 0) {
          resolve(null);
          return;
        }
        const dimensions = { width, height };
        remember(imageSrc, dimensions);
        resolve(dimensions);
      },
      () => resolve(null),
    );
  }).finally(() => inFlightProbes.delete(imageSrc));
  inFlightProbes.set(imageSrc, probe);
  return probe;
};

export const useImageDimensions = (imageSrc: string, maxWidth = 300, maxHeight = 360) => {
  // Tagged with its URI so a recycled row never lays out with the previous image's size.
  const [loaded, setLoaded] = useState<{ uri: string; dimensions: Dimensions } | null>(null);

  useEffect(() => {
    if (imageDimensionsCache.has(imageSrc)) return undefined;
    let isMounted = true;
    loadImageDimensions(imageSrc).then(dimensions => {
      if (isMounted && dimensions) setLoaded({ uri: imageSrc, dimensions });
    });
    return () => {
      isMounted = false;
    };
  }, [imageSrc]);

  const imageDimensions =
    imageDimensionsCache.get(imageSrc) ?? (loaded?.uri === imageSrc ? loaded.dimensions : null);

  const imageStyle = useMemo(() => {
    const fallbackHeight = Math.round(maxWidth * 0.75);
    if (!imageDimensions) {
      return { width: maxWidth, height: fallbackHeight };
    }
    const imageRatio = imageDimensions.width / imageDimensions.height;
    let width = Math.min(maxWidth, imageDimensions.width);
    let height = Math.round(width / imageRatio);

    if (height > maxHeight) {
      const scale = maxHeight / height;
      width = Math.round(width * scale);
      height = maxHeight;
    }

    return { width, height };
  }, [imageDimensions, maxHeight, maxWidth]);

  return imageStyle;
};
