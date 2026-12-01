"use client";

import { motion, type MotionValue, useMotionValue, useTransform } from "motion/react";

const LAYER_SIZE = 512;

export function ReferenceCoverFlight({
  src,
  ratio,
  left,
  top,
  width,
  height,
  opacity,
  scale,
}: {
  src: string;
  ratio: number;
  left: MotionValue<number>;
  top: MotionValue<number>;
  width: MotionValue<number>;
  height: MotionValue<number>;
  opacity: MotionValue<number>;
  scale: MotionValue<number>;
}) {
  const naturalRatio = useMotionValue(ratio);
  const frameTransform = useTransform(() => {
    const zoom = scale.get();
    const x = left.get() + width.get() * (1 - zoom) / 2;
    const y = top.get() + height.get() * (1 - zoom) / 2;
    return `translate3d(${x}px, ${y}px, 0) scale(${width.get() * zoom / LAYER_SIZE}, ${height.get() * zoom / LAYER_SIZE})`;
  });
  const cropTransform = useTransform(() => {
    const zoom = scale.get();
    const x = left.get() + width.get() * (1 - zoom) / 2 + zoom;
    const y = top.get() + height.get() * (1 - zoom) / 2 + zoom;
    return `translate3d(${x}px, ${y}px, 0) scale(${Math.max(0, width.get() - 2) * zoom / LAYER_SIZE}, ${Math.max(0, height.get() - 2) * zoom / LAYER_SIZE})`;
  });
  const imageTransform = useTransform(() => {
    // Compensate for the rectangular crop's scale so the photo stays equivalent to object-fit: cover.
    const cropRatio = Math.max(1, width.get() - 2) / Math.max(1, height.get() - 2);
    const relativeRatio = naturalRatio.get() / cropRatio;
    return `translate(-50%, -50%) scale(${Math.max(1, relativeRatio)}, ${Math.max(1, 1 / relativeRatio)})`;
  });

  return (
    <motion.div
      aria-hidden="true"
      data-reference-flight=""
      style={{ opacity }}
      className="pointer-events-none absolute inset-0 z-[62]"
    >
      <motion.div
        style={{ transform: frameTransform, width: LAYER_SIZE, height: LAYER_SIZE }}
        className="absolute top-0 left-0 origin-top-left bg-g2"
      >
        <div className="absolute inset-0 bg-line/60" />
      </motion.div>
      <motion.div
        style={{ transform: cropTransform, width: LAYER_SIZE, height: LAYER_SIZE }}
        className="absolute top-0 left-0 origin-top-left overflow-hidden bg-g2"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <motion.img
          src={src}
          alt=""
          draggable={false}
          onLoad={({ currentTarget: image }) => {
            if (image.naturalHeight) naturalRatio.set(image.naturalWidth / image.naturalHeight);
          }}
          style={{ transform: imageTransform }}
          className="absolute top-1/2 left-1/2 size-full"
        />
      </motion.div>
    </motion.div>
  );
}
