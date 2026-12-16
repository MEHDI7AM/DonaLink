"use client";

import clsx from "clsx";
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui";
import type { ItemPayload, WizardImage } from "@/lib/donation-types";
import { StepCard } from "./fields";
import type { WizardEnv } from "./types";

type Upload = { key: string; name: string; status: "uploading" | "error"; error?: string };

/** Phone photos are huge; shrink them in the browser so uploads are quick on a bad connection. */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 1_500_000) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.88));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

async function json(res: Response): Promise<{ error?: string } & Record<string, unknown>> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

export function StepPhotos({
  donationId, items, images, setImages, env,
}: {
  donationId: string | null; items: ItemPayload[]; images: WizardImage[]; setImages: Dispatch<SetStateAction<WizardImage[]>>; env: WizardEnv;
}) {
  const [target, setTarget] = useState<string>(items.length === 1 ? items[0].id : "");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const itemName = (id: string | null) => (id ? items.find((i) => i.id === id)?.name || "Product" : "Whole donation");

  async function upload(list: FileList | File[]) {
    setMessage(null);
    if (!donationId) return setMessage("Please go back one step and continue again so your donation is saved first.");
    const files = Array.from(list);
    let count = images.length;
    for (const original of files) {
      const key = crypto.randomUUID();
      if (count >= env.maxImagesPerDonation) {
        setMessage(`A donation can have up to ${env.maxImagesPerDonation} photos.`);
        break;
      }
      if (target && images.filter((i) => i.itemId === target).length >= env.maxImagesPerItem) {
        setMessage(`A product can have up to ${env.maxImagesPerItem} photos.`);
        break;
      }
      setUploads((u) => [...u, { key, name: original.name, status: "uploading" }]);
      try {
        const file = await shrink(original);
        const fd = new FormData();
        fd.set("file", file);
        if (target) fd.set("itemId", target);
        const res = await fetch(`/api/donations/${donationId}/images`, { method: "POST", body: fd });
        const body = await json(res);
        if (!res.ok || !body.image) throw new Error(body.error || "Upload failed. Please try again.");
        const image = body.image as WizardImage;
        setImages((prev) => [...prev.map((x) => (image.isCover ? { ...x, isCover: false } : x)), image]);
        setUploads((u) => u.filter((x) => x.key !== key));
        count++;
      } catch (err) {
        setUploads((u) => u.map((x) => (x.key === key ? { ...x, status: "error", error: (err as Error).message } : x)));
      }
    }
  }

  async function setCover(id: string) {
    const res = await fetch(`/api/images/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cover: true }) });
    if (res.ok) setImages((prev) => prev.map((x) => ({ ...x, isCover: x.id === id })));
    else setMessage((await json(res)).error || "Could not change the cover photo.");
  }
  async function assign(id: string, itemId: string) {
    const res = await fetch(`/api/images/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId: itemId || null }) });
    if (res.ok) setImages((prev) => prev.map((x) => (x.id === id ? { ...x, itemId: itemId || null } : x)));
    else setMessage((await json(res)).error || "Could not move the photo.");
  }
  async function remove(id: string) {
    const res = await fetch(`/api/images/${id}`, { method: "DELETE" });
    if (!res.ok) return setMessage((await json(res)).error || "Could not delete the photo.");
    setImages((prev) => {
      const rest = prev.filter((x) => x.id !== id);
      // the server promotes the oldest remaining photo to cover; mirror that here
      return rest.length > 0 && !rest.some((x) => x.isCover) ? rest.map((x, i) => ({ ...x, isCover: i === 0 })) : rest;
    });
  }

  return (
    <StepCard title="Add photos" description="Photos are the single best way to get your donation noticed. Show the real condition, including any wear.">
      {message && <Alert tone="warn">{message}</Alert>}
      {items.length > 1 && (
        <div>
          <label className="label" htmlFor="photoTarget">These photos show</label>
          <select id="photoTarget" className="field max-w-sm pr-10" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">The whole donation</option>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name || "Product"}</option>)}
          </select>
          <p className="hint">You can move a photo to another product later.</p>
        </div>
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) void upload(e.dataTransfer.files); }}
        className={clsx("grid place-items-center gap-3 rounded-2xl border-2 border-dashed p-8 text-center transition-colors", dragging ? "border-brand-500 bg-brand-50" : "border-sand-300 bg-sand-50")}
      >
        <Icon name="image-plus" className="size-10 text-brand-600" />
        <p className="font-semibold text-sand-900">Drag photos here, or choose how to add them</p>
        <div className="flex flex-wrap justify-center gap-3">
          <button type="button" className="btn-primary" onClick={() => fileRef.current?.click()}>
            <Icon name="upload" className="size-5" /> Choose photos
          </button>
          <button type="button" className="btn-secondary" onClick={() => camRef.current?.click()}>
            <Icon name="camera" className="size-5" /> Take a photo
          </button>
        </div>
        <p className="hint">JPEG, PNG or WebP · up to {env.maxImagesPerDonation} photos · location data is removed automatically</p>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { if (e.target.files) void upload(e.target.files); e.target.value = ""; }} />
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { if (e.target.files) void upload(e.target.files); e.target.value = ""; }} />
      </div>

      {uploads.length > 0 && (
        <ul className="grid gap-2" aria-live="polite">
          {uploads.map((u) => (
            <li key={u.key} className={clsx("flex items-center gap-3 rounded-xl border p-3 text-sm", u.status === "error" ? "border-danger-300 bg-danger-50" : "border-sand-200 bg-white")}>
              {u.status === "uploading" ? <Icon name="loader" className="size-4 animate-spin text-brand-600" /> : <Icon name="alert" className="size-4 text-danger-600" />}
              <span className="grow truncate">{u.name}</span>
              {u.status === "error" ? (
                <>
                  <span className="text-danger-700">{u.error}</span>
                  <button type="button" className="btn-ghost btn-sm" onClick={() => setUploads((x) => x.filter((y) => y.key !== u.key))}>Dismiss</button>
                </>
              ) : <span className="text-sand-600">Uploading…</span>}
            </li>
          ))}
        </ul>
      )}

      {images.length === 0 && uploads.length === 0 && (
        <Alert tone="info">No photos yet. You can continue without, but donations with photos are requested much more often.</Alert>
      )}

      {images.length > 0 && (
        <ul className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          {images.map((img) => (
            <li key={img.id} className="overflow-hidden rounded-2xl border border-sand-200 bg-white">
              <div className="relative aspect-[4/3] bg-sand-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.thumbUrl} alt={`Photo of ${itemName(img.itemId)}`} className="size-full object-cover" />
                {img.isCover && <span className="badge-green absolute left-2 top-2">Cover photo</span>}
              </div>
              <div className="grid gap-2 p-3">
                {items.length > 1 && (
                  <select aria-label="This photo shows" className="field min-h-10 py-1 pr-9 text-sm" value={img.itemId ?? ""} onChange={(e) => void assign(img.id, e.target.value)}>
                    <option value="">Whole donation</option>
                    {items.map((i) => <option key={i.id} value={i.id}>{i.name || "Product"}</option>)}
                  </select>
                )}
                <div className="flex gap-2">
                  {!img.isCover && (
                    <button type="button" className="btn-secondary btn-sm grow" onClick={() => void setCover(img.id)}>
                      <Icon name="star" className="size-4" /> Make cover
                    </button>
                  )}
                  <button type="button" className="btn-ghost btn-sm text-danger-700" aria-label="Delete this photo" onClick={() => void remove(img.id)}>
                    <Icon name="trash" className="size-4" /> Delete
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </StepCard>
  );
}
