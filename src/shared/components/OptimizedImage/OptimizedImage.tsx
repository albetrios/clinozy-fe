import { useState } from 'react';

interface OptimizedImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
  width: number;
  height: number;
  fallback?: string;
}

/**
 * Optimized image component with WebP fallback, lazy loading,
 * async decoding, and error fallback support.
 *
 * Use for avatars, logos, and any user-provided images.
 */
export function OptimizedImage({
  src,
  alt,
  width,
  height,
  fallback,
  className,
  ...props
}: OptimizedImageProps) {
  const [error, setError] = useState(false);
  const webpSrc = src.replace(/\.(png|jpg|jpeg)$/i, '.webp');
  // A WebP twin exists only for our own .png/.jpg paths: a signed URL (its query string) has
  // none, and after an error the <source> would hide the fallback.
  const offerWebp = webpSrc !== src && !error;

  return (
    <picture>
      {offerWebp ? <source srcSet={webpSrc} type="image/webp" /> : null}
      <img
        src={error && fallback ? fallback : src}
        alt={alt}
        width={width}
        height={height}
        loading="lazy"
        decoding="async"
        className={className}
        onError={() => setError(true)}
        {...props}
      />
    </picture>
  );
}
