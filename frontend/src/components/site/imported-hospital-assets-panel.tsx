"use client";
import AnimatedDetails from "@/components/common/animated-details";

import { relativeDayLabel } from "@/lib/relative-day";
import PhotoSkeleton from "@/components/common/photo-skeleton";

import CircleLoader from "@/components/icons/circle-loader";

import {
  type ImportedMaintenance,
  type ImportedPhoto,
  useImportedHospitalAssetsQuery,
} from "@/hooks/use-imported-hospital-assets-query";
import { useAuth } from "@/components/provider/auth-provider";
import { apiFetchBlob } from "@/lib/api";
import Image from "@/components/common/loading-photo";
import PhotoModal from "@/components/common/photo-modal";
import PhotoPreviewLink from "@/components/common/photo-preview-link";
import Link from "@/components/common/app-link";
import { useEffect, useState } from "react";

const SERVICE_LABELS: Record<string, string> = {
  PM: "정기점검",
  REPAIR: "고장수리",
  COLDHEAD: "Cold Head",
  ACR: "ACR",
  INSTALL: "설치",
  CALL: "전화지원",
  ETC: "기타",
};

export default function ImportedHospitalAssetsPanel({
  siteId,
  returnPath,
  embedded = false,
}: {
  siteId: string;
  returnPath: string;
  embedded?: boolean;
}) {
  const { session, isLoading: isAuthLoading } = useAuth();
  const query = useImportedHospitalAssetsQuery(siteId, Boolean(session));

  if (isAuthLoading || (session && query.isLoading)) {
    return (
      <section className="dark:border-background-dark-secondary dark:bg-background-dark-card mb-3 rounded-xl border bg-white p-4 shadow-sm">
        <div className="flex justify-center py-4"><CircleLoader /></div>
      </section>
    );
  }

  if (!session) {
    return (
      <section className="dark:border-background-dark-secondary dark:bg-background-dark-card mb-3 rounded-xl border bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {!embedded && <h2 className="font-extrabold">기존 장비·부품</h2>}
            <p className="text-text-secondary dark:text-text-dark-primary/65 mt-1 text-sm">
              사내 장비, 부품, 정비 이력은 로그인 후 볼 수 있습니다.
            </p>
          </div>
          <Link
            href={`/login?next=${encodeURIComponent(returnPath)}`}
            className="bg-button-primary hover:bg-button-primary-hover inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-bold text-white"
          >
            로그인
          </Link>
        </div>
      </section>
    );
  }

  if (query.isError || !query.data) {
    return (
      <section className="dark:border-background-dark-secondary dark:bg-background-dark-card mb-3 rounded-xl border bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            {!embedded && <h2 className="font-extrabold">기존 장비·부품</h2>}
            <p className="text-text-secondary dark:text-text-dark-primary/65 mt-1 text-sm">
              이관된 장비·정비이력이 없거나 정보를 불러올 수 없습니다.
            </p>
          </div>
          <button
            type="button"
            onClick={() => query.refetch()}
            className="min-h-10 rounded-lg border px-3 text-sm font-bold"
          >
            다시 시도
          </button>
        </div>
      </section>
    );
  }

  const data = query.data;
  if (embedded && !data.equipment.length && !data.components.length)
    return null;

  return (
    <section
      className={
        embedded
          ? "min-w-0"
          : "dark:border-background-dark-secondary dark:bg-background-dark-card mb-3 min-w-0 rounded-xl border bg-white p-3 shadow-sm sm:p-4"
      }
    >
      <div
        className={
          embedded
            ? "hidden"
            : "flex flex-wrap items-start justify-between gap-2"
        }
      >
        <div>
          <h2 className="text-lg font-extrabold">기존 장비·부품</h2>
          <p className="text-text-secondary dark:text-text-dark-primary/65 mt-0.5 text-xs sm:text-sm">
            이전 서비스 기록
            {data.site.address ? ` · ${data.site.address}` : ""}
          </p>
        </div>
        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
          연결됨 · {data.site.mreyesSiteId}
        </span>
      </div>

      <div className="mt-3">
        {
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {data.equipment.map((equipment) => (
              <article
                key={equipment.id}
                className="dark:border-background-dark-secondary rounded-lg border p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <strong className="break-words">
                    {equipment.model || equipment.equipmentType || "장비"}
                  </strong>
                  <Status value={equipment.status} />
                </div>
                <p className="text-text-secondary dark:text-text-dark-primary/70 mt-1 text-sm">
                  {join([
                    equipment.manufacturer,
                    equipment.magneticFieldTesla
                      ? `${equipment.magneticFieldTesla}T`
                      : null,
                    equipment.serialNumber
                      ? `S/N ${equipment.serialNumber}`
                      : null,
                  ]) || "상세 정보 미등록"}
                </p>
                <p className="text-text-secondary dark:text-text-dark-primary/55 mt-1 text-xs">
                  {join([
                    equipment.softwareVersion
                      ? `SW ${equipment.softwareVersion}`
                      : null,
                    equipment.installedAt
                      ? `설치 ${date(equipment.installedAt)}`
                      : null,
                  ])}
                </p>
              </article>
            ))}
            {!data.equipment.length && <Empty text="등록된 장비가 없습니다." />}
          </div>
        }

        {data.components.length > 0 && (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {data.components.map((component) => {
              const equipment = data.equipment.find(
                (item) => item.id === component.equipmentId,
              );
              return (
                <article
                  key={component.id}
                  className="dark:border-background-dark-secondary rounded-lg border p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <strong className="break-words">{component.name}</strong>
                    <Status value={component.status} />
                  </div>
                  <p className="text-text-secondary dark:text-text-dark-primary/70 mt-1 text-sm">
                    {join([
                      component.componentType,
                      component.partNumber
                        ? `P/N ${component.partNumber}`
                        : null,
                      component.serialNumber
                        ? `S/N ${component.serialNumber}`
                        : null,
                    ]) || "부품 상세 미등록"}
                  </p>
                  <p className="text-text-secondary dark:text-text-dark-primary/55 mt-1 text-xs">
                    {join([
                      equipment?.model ? `장비 ${equipment.model}` : null,
                      component.installedAt
                        ? `설치 ${date(component.installedAt)}`
                        : null,
                      component.replacedAt
                        ? `교체 ${date(component.replacedAt)}`
                        : null,
                    ])}
                  </p>
                  {component.notes && (
                    <p className="mt-2 text-sm whitespace-pre-wrap">
                      {component.notes}
                    </p>
                  )}
                </article>
              );
            })}
            {!data.components.length && (
              <Empty text="등록된 부품이 없습니다." />
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export function MaintenanceRow({
  item,
  siteId,
  showRelativeDate = false,
}: {
  showRelativeDate?: boolean;
  item: ImportedMaintenance;
  siteId: string;
}) {
  const title =
    item.serviceTitle ||
    SERVICE_LABELS[item.serviceType ?? ""] ||
    item.equipmentName ||
    "정비 기록";
  const details = [
    ["증상", item.symptom],
    ["작업 내용", item.description],
    ["사용·교체 부품", item.partsDetails],
    ["특이사항", item.specialNotes],
    ["비고", item.remarks],
    ["후속 조치", item.followUp],
  ].filter((entry) => entry[1]);
  return (
    <AnimatedDetails className="dark:border-background-dark-secondary group rounded-lg border p-3">
      <summary className="flex min-h-10 cursor-pointer list-none items-start justify-between gap-3">
        <span className="min-w-0">
          <strong className="block break-words">{title}</strong>
          <span className="text-text-secondary dark:text-text-dark-primary/65 mt-1 block text-xs sm:text-sm">
            {join([
              item.workDate ? `${date(item.workDate)}${showRelativeDate ? ` ${relativeDayLabel(item.workDate)}` : ""}` : null,
              item.equipmentName,
              item.modelName,
              item.engineerName ? `담당 ${item.engineerName}` : null,
            ]) || "상세 정보 미등록"}
          </span>
        </span>
        <span className="shrink-0 text-sm font-bold group-open:hidden">
          열기
        </span>
        <span className="hidden shrink-0 text-sm font-bold group-open:inline">
          닫기
        </span>
      </summary>
      <div className="dark:border-background-dark-secondary mt-2 border-t pt-3">
        <div className="mb-3 flex flex-wrap gap-2 text-xs">
          <Status value={item.status} />
          {item.contractType && <Tag text={`계약 ${item.contractType}`} />}
          {item.workStartTime && (
            <Tag
              text={`${item.workStartTime.slice(0, 5)}${item.workEndTime ? `–${item.workEndTime.slice(0, 5)}` : ""}`}
            />
          )}
          {item.photos.length > 0 && (
            <Tag text={`사진 ${item.photos.length}장`} />
          )}
        </div>
        {details.length ? (
          <dl className="space-y-3">
            {details.map(([label, value]) => (
              <div key={label}>
                <dt className="text-text-secondary dark:text-text-dark-primary/60 text-xs font-bold">
                  {label}
                </dt>
                <dd className="mt-0.5 text-sm leading-6 whitespace-pre-wrap">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-text-secondary dark:text-text-dark-primary/60 text-sm">
            추가 작업 내용이 없습니다.
          </p>
        )}
        {item.photos.length > 0 && (
          <PhotoGrid
            siteId={siteId}
            maintenanceId={item.id}
            photos={item.photos}
          />
        )}
      </div>
    </AnimatedDetails>
  );
}

function PhotoGrid({
  siteId,
  maintenanceId,
  photos,
}: {
  siteId: string;
  maintenanceId: number;
  photos: ImportedPhoto[];
}) {
  return (
    <div className="mt-4">
      <h3 className="text-text-secondary dark:text-text-dark-primary/60 mb-2 text-xs font-bold">
        작업 사진
      </h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {photos.map((photo) => (
          <ImportedPhotoThumbnail
            key={photo.id}
            siteId={siteId}
            maintenanceId={maintenanceId}
            photo={photo}
            photos={photos}
          />
        ))}
      </div>
    </div>
  );
}

function ImportedPhotoThumbnail({
  siteId,
  maintenanceId,
  photo: initialPhoto,
  photos,
}: {
  siteId: string;
  maintenanceId: number;
  photo: ImportedPhoto;
  photos: ImportedPhoto[];
}) {
  const [expanded, setExpanded] = useState(false);
  const [index, setIndex] = useState(photos.findIndex(item => item.id === initialPhoto.id));
  const photo = photos[index] || initialPhoto;
  const [source, setSource] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    apiFetchBlob(
      `/sites/${encodeURIComponent(siteId)}/imported-hospital-assets/maintenance/${maintenanceId}/photos/${photo.id}`,
    )
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setSource(objectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [maintenanceId, photo.id, siteId]);

  if (failed) {
    return (
      <div className="text-text-secondary dark:text-text-dark-primary/60 flex aspect-[4/3] items-center justify-center rounded-lg border border-dashed p-2 text-center text-xs">
        사진을 불러오지 못했습니다.
      </div>
    );
  }

  if (!source) {
    return (
      <PhotoSkeleton />
    );
  }

  return (
    <>
    <PhotoPreviewLink
      href={source}
      onOpen={() => setExpanded(true)}
      className="dark:border-background-dark-secondary group/photo relative block aspect-[4/3] overflow-hidden rounded-lg border bg-slate-100"
      label="정비 작업 사진"
    >
      <Image
        src={source}
        alt="정비 작업 사진"
        fill
        unoptimized
        sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
        className="object-cover transition-transform group-hover/photo:scale-[1.02]"
      />
    </PhotoPreviewLink>
    {expanded && <PhotoModal onClose={() => setExpanded(false)} onPrevious={photos.length > 1 ? () => setIndex(i => (i - 1 + photos.length) % photos.length) : undefined} onNext={photos.length > 1 ? () => setIndex(i => (i + 1) % photos.length) : undefined}><section className="photo-modal-content"><Image src={source} alt="정비 작업 사진" width={1600} height={1200} unoptimized onClick={event => event.stopPropagation()} /></section></PhotoModal>}
    </>
  );
}

function Status({ value }: { value: string | null }) {
  const label =
    (
      {
        ACTIVE: "사용 중",
        REMOVED: "사용 종료",
        REPLACED: "교체됨",
        RECEIVED: "접수",
        IN_PROGRESS: "진행 중",
        COMPLETED: "완료",
      } as Record<string, string>
    )[value ?? ""] ??
    value ??
    "상태 미등록";
  return (
    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
      {label}
    </span>
  );
}

function Tag({ text }: { text: string }) {
  return (
    <span className="rounded-full bg-slate-100 px-2 py-1 font-semibold dark:bg-slate-800">
      {text}
    </span>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="text-text-secondary dark:text-text-dark-primary/60 rounded-lg border border-dashed p-4 text-sm md:col-span-2">
      {text}
    </p>
  );
}

function join(values: (string | null | undefined)[]) {
  return values.filter(Boolean).join(" · ");
}

function date(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : value;
}
