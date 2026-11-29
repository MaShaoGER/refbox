import * as React from "react";
import { ExploreGallery } from "@/components/gallery/explore-gallery";
import { MasonrySkeleton } from "@/components/gallery/masonry-grid";

export default function HomePage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto w-full max-w-[1600px] px-4 py-8 sm:px-6">
          <MasonrySkeleton />
        </div>
      }
    >
      <ExploreGallery />
    </React.Suspense>
  );
}
