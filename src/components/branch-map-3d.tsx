"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MlMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { saveBranchRadius } from "@/app/(app)/organization/actions";
import { cn } from "@/lib/util";
import { useAnimatedDialog } from "./confirm-dialog";
import { Icon } from "./icons";
import { SubmitButton } from "./submit-button";
import { btn } from "./ui";

/** วงกลมรัศมี r เมตรรอบจุด (lng, lat) เป็นรูปหลายเหลี่ยม 96 มุม */
function ring(lng: number, lat: number, r: number, n = 96): [number, number][] {
  const dLat = r / 111_320;
  const dLng = r / (111_320 * Math.cos((lat * Math.PI) / 180));
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return pts;
}

/** พื้นวงกลม + รั้ว (วงแหวนหนา ~1.6 ม.) สำหรับรัศมี r */
function zoneData(lng: number, lat: number, r: number) {
  const outer = ring(lng, lat, r);
  const inner = ring(lng, lat, Math.max(r - 1.6, 1)).reverse();
  return {
    zone: { type: "Feature" as const, properties: {}, geometry: { type: "Polygon" as const, coordinates: [outer] } },
    fence: { type: "Feature" as const, properties: {}, geometry: { type: "Polygon" as const, coordinates: [outer, inner] } },
  };
}

let protocolAdded = false;
/** ความสูงตึก (ม.): ใช้ค่าในข้อมูล → จำนวนชั้น × 3.2 → ไม่มีเลยถือเป็นบ้าน 2 ชั้น (~7 ม.) */
const H = ["case", ["has", "height"], ["to-number", ["get", "height"]], ["has", "num_floors"], ["*", ["to-number", ["get", "num_floors"]], 3.2], 7] as unknown as number;
const OVERTURE = "https://overturemaps-extras-us-west-2.s3.amazonaws.com";
const PITCH_3D = 58;

/**
 * ไฟล์ตึกของ Overture รอบล่าสุด — Overture ออกรอบใหม่ทุกเดือนและเก็บไว้แค่ 2 รอบล่าสุด
 * จึงถามรายชื่อโฟลเดอร์ก่อนแล้วเลือกรอบใหม่สุด (จำไว้ในแท็บนี้) · ถามไม่ได้ = ใช้ตึกจาก OSM แทน
 */
async function overtureBuildingsUrl(): Promise<string | null> {
  try {
    const hit = sessionStorage.getItem("kin-ov-release");
    if (hit) return `${OVERTURE}/tiles/${hit}/buildings.pmtiles`;
    const xml = await (await fetch(`${OVERTURE}/?list-type=2&prefix=tiles/&delimiter=/`)).text();
    const rel = [...xml.matchAll(/tiles\/(\d{4}-\d{2}-\d{2}\.\d+)\//g)].map((m) => m[1]).sort().pop();
    if (!rel) return null;
    sessionStorage.setItem("kin-ov-release", rel);
    return `${OVERTURE}/tiles/${rel}/buildings.pmtiles`;
  } catch {
    return null;
  }
}

/** ซูมที่ทำให้วงรัศมีเต็มกรอบพอดี (ประมาณ) */
function zoomFor(r: number, lat: number, w: number, h: number) {
  const mPerPx = (r * (w < 640 ? 3 : 2.6)) / Math.min(w, h);
  return Math.min(18.5, Math.max(12, Math.log2((156_543.03 * Math.cos((lat * Math.PI) / 180)) / mPerPx)));
}

/** เปิด/ปิดตึก 3 มิติ — ครั้งแรกที่เปิดถึงจะโหลดข้อมูลตึก (ประมาณ 4 MB) */
async function setBuildings(map: MlMap, on: boolean) {
  const vis = (id: string, v: boolean) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", v ? "visible" : "none");
  if (on && !map.getSource("ov") && !map.getLayer("ov-3d")) {
    const url = await overtureBuildingsUrl();
    if (url && !map.getSource("ov")) {
      map.addSource("ov", { type: "vector", url: `pmtiles://${url}`, attribution: '<a href="https://docs.overturemaps.org/attribution" target="_blank">&copy; Overture Maps Foundation</a>' });
      map.addLayer(
        {
          id: "ov-3d",
          type: "fill-extrusion",
          source: "ov",
          "source-layer": "building",
          minzoom: 13,
          filter: ["!=", ["get", "is_underground"], true],
          paint: {
            "fill-extrusion-height": H,
            "fill-extrusion-base": ["case", ["has", "min_height"], ["to-number", ["get", "min_height"]], 0],
            "fill-extrusion-color": ["interpolate", ["linear"], H, 0, "#ece4d8", 12, "#dccdb9", 40, "#c4ab8d", 100, "#a68a69"],
            "fill-extrusion-opacity": 0.95,
          },
        },
        "zone-line",
      );
    }
  }
  const hasOv = !!map.getLayer("ov-3d");
  vis("ov-3d", on);
  // ไม่มีข้อมูล Overture (โหลดไม่ได้) → ใช้ตึกจาก OpenStreetMap ในสไตล์แผนที่แทน
  vis("building-3d", on && !hasOv);
  vis("building", !on);
  map.easeTo(on ? { pitch: PITCH_3D, bearing: -25, duration: 1200 } : { pitch: 0, bearing: 0, duration: 900 });
  if (on && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    // หมุนรอบจุดช้าๆ ให้เห็นตึกรอบด้าน
    map.once("moveend", () => map.easeTo({ bearing: 35, duration: 6000, easing: (t: number) => t * (2 - t) }));
  }
}

/**
 * ชื่อสาขาที่กดได้ → หน้าต่างแผนที่ของสาขา: วงรัศมีที่ลงเวลาได้ + หมุดตำแหน่ง
 * - ลากแถบปรับรัศมี วงขยับตามทันที แล้วกด "บันทึกรัศมี"
 * - ปุ่ม "แสดงตึก 3 มิติ" — โหลดข้อมูลตึกเฉพาะตอนกด
 * ไลบรารีแผนที่ก็โหลดเฉพาะตอนเปิดหน้าต่างนี้ · แผนที่จาก OpenFreeMap + ตึกจาก Overture ไม่ต้องใช้คีย์
 */
export function BranchMap3D({
  id,
  name,
  code,
  address,
  lat,
  lng,
  radiusM,
}: {
  id: number;
  name: string;
  code: string;
  address?: string | null;
  lat: number;
  lng: number;
  radiusM: number;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [r, setR] = useState(radiusM);
  const [savedR, setSavedR] = useState(radiusM);
  const [show3d, setShow3d] = useState(false);
  const [busy3d, setBusy3d] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const rRef = useRef(r);
  rRef.current = r;
  useAnimatedDialog(dlg, open);

  // บันทึกแล้วหน้าโหลดค่าใหม่มา → ถือค่าใหม่เป็นค่าตั้งต้น
  if (savedR !== radiusM) {
    setSavedR(radiusM);
    setR(radiusM);
  }

  useEffect(() => {
    if (!open || !box.current) return;
    let cancelled = false;
    let loaded = false;
    setLoading(true);
    setFailed(null);
    setShow3d(false);
    // เน็ตช้า/ถูกบล็อก: รอ 25 วิ ยังไม่ขึ้น = แจ้งพร้อมปุ่มลองใหม่
    const slow = setTimeout(() => !loaded && !cancelled && setFailed("ใช้เวลานานเกินไป อาจเป็นเพราะอินเทอร์เน็ตช้าหรือเครือข่ายบล็อกเว็บแผนที่"), 25_000);
    (async () => {
      const ml = await import("maplibre-gl");
      // ตัวประมวลผลแผนที่ (worker) วางไว้ที่ public/ — สคริปต์ postinstall คัดลอกจาก node_modules ให้ตรงเวอร์ชันเสมอ
      ml.setWorkerUrl(`/maplibre-gl-worker.mjs?v=${ml.getVersion()}`);
      if (!protocolAdded) {
        const { Protocol } = await import("pmtiles");
        ml.addProtocol("pmtiles", new Protocol().tile);
        protocolAdded = true;
      }
      if (cancelled || !box.current) return;
      const el = box.current;
      if (!document.createElement("canvas").getContext("webgl2") && !document.createElement("canvas").getContext("webgl")) {
        setFailed("เบราว์เซอร์นี้ปิดการแสดงผล 3 มิติ (WebGL) อยู่ ลองเปิดด้วย Chrome หรือเปิด Hardware acceleration");
        return;
      }
      const map = new ml.Map({
        container: el,
        style: "https://tiles.openfreemap.org/styles/liberty",
        center: [lng, lat],
        zoom: zoomFor(rRef.current, lat, el.clientWidth, el.clientHeight),
        maxPitch: 80,
        attributionControl: { compact: true },
      });
      mapRef.current = map;
      map.addControl(new ml.NavigationControl({ visualizePitch: true }), "top-right");
      map.on("error", (e: { error?: { message?: string }; sourceId?: string; tile?: unknown }) => {
        // ไทล์บางชิ้นโหลดพลาดไม่เป็นไร (แผนที่ยังใช้ได้) — แจ้งเฉพาะตอนโหลดสไตล์แผนที่ไม่ได้
        if (loaded || e.sourceId || e.tile) return;
        if (!map.isStyleLoaded()) setFailed("โหลดแผนที่ไม่ได้ (" + (e.error?.message ?? "ไม่ทราบสาเหตุ") + ")");
      });

      map.on("load", () => {
        if (cancelled) return;
        loaded = true;
        setFailed(null);
        // เริ่มเป็นแผนที่เรียบ (ยังไม่โหลดตึก 3 มิติ)
        if (map.getLayer("building-3d")) {
          map.setLayoutProperty("building-3d", "visibility", "none");
          map.setPaintProperty("building-3d", "fill-extrusion-color", ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 0], 0, "#e9e1d6", 20, "#d9cbb8", 60, "#bfa88c"]);
          map.setLayerZoomRange("building-3d", 13, 24);
        }

        const d = zoneData(lng, lat, rRef.current);
        map.addSource("zone", { type: "geojson", data: d.zone });
        map.addSource("fence", { type: "geojson", data: d.fence });
        map.addSource("pin", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [lng, lat] } } });
        // พื้นที่ลงเวลาได้ (ระบายพื้น) + เส้นขอบ + รั้วโปร่งยกสูง (เห็นเมื่อเอียงเป็น 3 มิติ)
        map.addLayer({ id: "zone-fill", type: "fill", source: "zone", paint: { "fill-color": "#10b981", "fill-opacity": 0.16 } }, map.getLayer("building-3d") ? "building-3d" : undefined);
        map.addLayer({ id: "zone-line", type: "line", source: "zone", paint: { "line-color": "#059669", "line-width": 2.5, "line-dasharray": [2, 1.2] } });
        map.addLayer({ id: "zone-fence", type: "fill-extrusion", source: "fence", paint: { "fill-extrusion-color": "#10b981", "fill-extrusion-height": 10, "fill-extrusion-base": 0, "fill-extrusion-opacity": 0.35 } });
        map.addLayer({ id: "pin-halo", type: "circle", source: "pin", paint: { "circle-radius": 14, "circle-color": "#7c5a2e", "circle-opacity": 0.18 } });

        const dot = document.createElement("div");
        dot.className = "kin-map-pin";
        new ml.Marker({ element: dot, anchor: "bottom" }).setLngLat([lng, lat]).addTo(map);

        // เครดิตแผนที่ย่อเป็นปุ่ม (i) ไว้ก่อน ไม่ให้บังแผนที่บนมือถือ
        el.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
        setLoading(false);
      });
    })().catch((err) => !cancelled && setFailed("โหลดแผนที่ไม่ได้ (" + (err instanceof Error ? err.message : String(err)) + ")"));

    return () => {
      cancelled = true;
      clearTimeout(slow);
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [open, lat, lng, attempt]);

  // ปรับรัศมี → วาดวงใหม่ทันที · ถ้าวงล้นกรอบ ค่อยซูมออกให้เห็นทั้งวง (รอหยุดลากก่อน)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || loading || !map.getSource("zone")) return;
    const d = zoneData(lng, lat, r);
    (map.getSource("zone") as import("maplibre-gl").GeoJSONSource).setData(d.zone);
    (map.getSource("fence") as import("maplibre-gl").GeoJSONSource).setData(d.fence);
    const t = setTimeout(() => {
      const b = map.getBounds();
      const dLat = r / 111_320;
      const dLng = r / (111_320 * Math.cos((lat * Math.PI) / 180));
      const fits = [[lng - dLng, lat - dLat], [lng + dLng, lat + dLat]].every(([x, y]) => b.contains([x, y]));
      if (!fits) map.fitBounds([[lng - dLng, lat - dLat], [lng + dLng, lat + dLat]], { padding: 48, duration: 600 });
    }, 450);
    return () => clearTimeout(t);
  }, [r, loading, lat, lng]);

  async function toggle3d() {
    const map = mapRef.current;
    if (!map || busy3d) return;
    const on = !show3d;
    setBusy3d(true);
    setShow3d(on);
    try {
      await setBuildings(map, on);
    } finally {
      setBusy3d(false);
    }
  }

  function close() {
    setOpen(false);
  }

  const changed = r !== radiusM;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group inline-flex items-center gap-1.5 text-left font-medium text-brand-900 hover:text-brand-600"
        title="ดูแผนที่และรัศมีลงเวลา"
      >
        {name}
        <Icon name="pin" className="size-3.5 text-brand-400 group-hover:text-brand-600" />
      </button>
      <dialog
        ref={dlg}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => {
          // หน้าต่างอยู่ในแถวตาราง (ที่กดแล้วไปหน้าแก้ไข) — ไม่ให้คลิก/ลากแผนที่ทะลุไปถึงแถว
          e.stopPropagation();
          if (e.target === dlg.current) close();
        }}
        className="kin-dialog no-print m-auto w-[min(96vw,1040px)] overflow-hidden rounded-3xl border border-brand-200/80 bg-white p-0 text-left shadow-2xl backdrop:bg-brand-950/40 backdrop:backdrop-blur-[2px] max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:pb-[env(safe-area-inset-bottom)]"
        aria-label={`แผนที่ ${name}`}
      >
        <div className="flex items-start gap-3 px-5 pt-4 pb-3 sm:px-6">
          <div className="min-w-0 flex-1">
            <h2 className="text-[17px] leading-snug font-semibold text-brand-900">{name}</h2>
            <p className="mt-0.5 text-xs text-stone-500">
              {code}
              {address ? ` · ${address}` : ""}
            </p>
          </div>
          <button type="button" onClick={close} className="-mr-2 rounded-full p-2 text-stone-500 hover:bg-brand-50 hover:text-brand-900" aria-label="ปิด">
            <Icon name="x" className="size-5" />
          </button>
        </div>

        <div className="relative h-[min(60vh,560px)] bg-[#f3efe8] max-sm:h-[52vh]">
          {open && (
            // กล่องนอกคุมขนาด — maplibre ใส่ position: relative ให้กล่องแผนที่เอง จึงต้องให้กล่องในเต็มความสูง
            <div className="absolute inset-0">
              <div ref={box} style={{ width: "100%", height: "100%" }} />
            </div>
          )}
          {loading && !failed && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-stone-500">กำลังโหลดแผนที่…</div>
          )}
          {failed && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#f3efe8] p-6 text-center text-sm text-stone-600">
              <p>{failed}</p>
              <button type="button" className={btn.primary} onClick={() => setAttempt((n) => n + 1)}>
                ลองใหม่
              </button>
            </div>
          )}
          <div className="absolute top-3 left-3 flex flex-col items-start gap-2">
            <div className="pointer-events-none rounded-2xl bg-white/90 px-3 py-2 text-xs text-stone-700 shadow-md backdrop-blur">
              <span className="flex items-center gap-2">
                <span className="inline-block size-3 rounded-full border-2 border-dashed border-emerald-600 bg-emerald-500/20" />
                พื้นที่ลงเวลาได้ รัศมี <b className="tabular-nums">{r}</b> ม.
              </span>
              <span className="mt-1 flex items-center gap-2">
                <span className="inline-block size-3 rounded-full bg-brand-700" />
                จุดที่ตั้งสาขา
              </span>
            </div>
            {!loading && !failed && (
              <button
                type="button"
                onClick={toggle3d}
                disabled={busy3d}
                aria-pressed={show3d}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold shadow-md transition disabled:opacity-70",
                  show3d ? "bg-brand-800 text-white hover:bg-brand-900" : "bg-white text-brand-800 hover:bg-brand-50",
                )}
              >
                <Icon name="org" className="size-4" />
                {busy3d ? "กำลังโหลดตึก…" : show3d ? "กลับเป็นแผนที่เรียบ" : "แสดงตึก 3 มิติ"}
              </button>
            )}
          </div>
        </div>

        <form action={saveBranchRadius} className="space-y-3 border-t border-brand-100 bg-brand-50/40 px-5 py-4 sm:px-6">
          <input type="hidden" name="id" value={id} />
          <div className="flex items-center gap-3">
            <label htmlFor={`r-${id}`} className="shrink-0 text-sm font-medium text-brand-900">
              รัศมีลงเวลา
            </label>
            <input
              id={`r-${id}`}
              type="range"
              min={20}
              max={500}
              step={10}
              value={Math.min(r, 500)}
              onChange={(e) => setR(Number(e.target.value))}
              className="h-2 min-w-0 flex-1 cursor-pointer accent-emerald-600"
            />
            <span className="flex shrink-0 items-center gap-1 text-sm text-stone-600">
              <input
                name="radiusM"
                type="number"
                inputMode="numeric"
                min={20}
                max={5000}
                value={r}
                onChange={(e) => setR(Math.max(0, Math.round(Number(e.target.value) || 0)))}
                onBlur={() => setR((v) => Math.min(5000, Math.max(20, v)))}
                className="w-20 rounded-lg border border-brand-200 bg-white px-2 py-1.5 text-right tabular-nums focus:border-brand-400 focus:outline-none"
              />
              ม.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex-1 text-xs text-stone-500">
              {changed ? (
                <>
                  เดิม {radiusM} ม. · ยังไม่ได้บันทึก{" "}
                  <button type="button" className="text-brand-600 underline underline-offset-2" onClick={() => setR(radiusM)}>
                    คืนค่าเดิม
                  </button>
                </>
              ) : (
                "แนะนำ 100–300 ม. เผื่อ GPS คลาดเคลื่อนในอาคาร"
              )}
            </span>
            <a className={btn.secondary} target="_blank" href={`https://maps.google.com/?q=${lat},${lng}`}>
              <Icon name="external" className="size-4" />
              <span className="max-sm:hidden">เปิดใน</span> Google Maps
            </a>
            <SubmitButton disabled={!changed || r < 20 || r > 5000}>บันทึกรัศมี</SubmitButton>
          </div>
        </form>
      </dialog>
    </>
  );
}
