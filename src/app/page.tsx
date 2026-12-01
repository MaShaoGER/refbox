import * as React from "react";
import { ExploreGallery } from "@/components/gallery/explore-gallery";
import { MasonrySkeleton } from "@/components/gallery/masonry-grid";

export default function HomePage() {
  return (
    <React.Suspense fallback={<MasonrySkeleton />}>
      <ExploreGallery />
    </React.Suspense>
  );
}
