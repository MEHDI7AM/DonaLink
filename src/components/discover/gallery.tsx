"use client";

import clsx from "clsx";
import { useState } from "react";
import { Icon } from "@/components/icons";

export function Gallery({ images, title }: { images: { id: string; alt: string }[]; title: string }) {
  const [i, setI] = useState(0);
  if (images.length === 0) {
    return (
      <div className="grid aspect-[4/3] place-items-center rounded-2xl bg-brand-50 text-brand-300" role="img" aria-label="No photo available">
        <Icon name="package" className="size-16" />
      </div>
    );
  }
  const cur = images[Math.min(i, images.length - 1)];
  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl bg-sand-100">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/images/${cur.id}`} alt={cur.alt || title} className="aspect-[4/3] w-full object-contain" />
        {images.length > 1 && (
          <>
            <button type="button" aria-label="Previous photo" onClick={() => setI((i - 1 + images.length) % images.length)}
              className="absolute left-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow ring-1 ring-sand-200 hover:bg-white">
              <Icon name="chevron-left" className="size-5" />
            </button>
            <button type="button" aria-label="Next photo" onClick={() => setI((i + 1) % images.length)}
              className="absolute right-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow ring-1 ring-sand-200 hover:bg-white">
              <Icon name="chevron-right" className="size-5" />
            </button>
            <span className="absolute bottom-3 right-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold text-white" aria-live="polite">{i + 1} / {images.length}</span>
          </>
        )}
      </div>
      {images.length > 1 && (
        <ul className="mt-3 flex gap-2 overflow-x-auto pb-1" aria-label="Photos">
          {images.map((im, k) => (
            <li key={im.id}>
              <button type="button" onClick={() => setI(k)} aria-label={`Show photo ${k + 1}`} aria-current={k === i}
                className={clsx("block size-16 shrink-0 overflow-hidden rounded-xl ring-2 sm:size-20", k === i ? "ring-brand-600" : "ring-transparent hover:ring-sand-300")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/images/${im.id}?size=thumb`} alt="" className="size-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
