"use client";

import { useState } from "react";
import type {
  Course,
  AvailabilityStatus,
  ElectiveAssignment,
  ElectiveDTO,
  OfferingBadge,
} from "@/lib/types";
import ElectivePicker, { projectionText } from "./ElectivePicker";
import type { BagItem, BagLayout } from "@/lib/electiveBag";
import { restrictionFor } from "@/lib/planning";
import EngineeringElectivePicker from "./EngineeringElectivePicker";
import ChainMiniature from "./ChainMiniature";
import RequirementTree from "./RequirementTree";
import { groupClass, groupColor, groupOf, spaceCode, toSentenceCase, nextTermCode, nextTermShort, termShort } from "./format";
import { ChevronRightIcon, CloseIcon, CheckIcon, ExternalIcon, BasketIcon } from "./icons";
import styles from "./explorer.module.css";

const CBU_OFERTA_URL = "https://educaciongeneral.uniandes.edu.co/cbu/";
const CBU_RULES_URL = "https://educaciongeneral.uniandes.edu.co/transicion-de-cbu/";
const OFERTA_CURSOS_URL = "https://ofertadecursos.uniandes.edu.co/";
const ELECTIVE_SLOT_KINDS = new Set(["ELECTIVA", "EFI", "CI"]);

/** "Electiva en Fundamentos de Ingeniería" — classified EFI, or an ELECTIVA
 * slot whose label says so ("ELECTIVA EN FUND. ING."). */
function isEfiSlot(course: Course): boolean {
  if (course.placeholderKind === "EFI") return true;
  const label = `${course.placeholderLabel ?? ""} ${course.name}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  return /FUNDAMENTOS? DE INGENIER|FUND\.? ?(DE )?ING/.test(label);
}

const TYPE_LABEL: Record<Course["type"], string> = {
  nucleo: "Núcleo",
  electiva: "Electiva",
  cbu: "Ciclo Básico Uniandino",
  complementaria: "Curso de libre elección",
  proyecto: "Proyecto",
};

function DescriptionBlock({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > 260;
  return (
    <div className={styles.descBox}>
      <span className={styles.sectionHeading}>Descripción</span>
      <p
        style={
          !expanded && long
            ? { display: "-webkit-box", WebkitLineClamp: 6, WebkitBoxOrient: "vertical", overflow: "hidden" }
            : undefined
        }
      >
        {text}
      </p>
      {long && (
        <button type="button" className={styles.descToggle} onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Ver menos" : "Ver más"}
        </button>
      )}
    </div>
  );
}

/** "Próxima oferta proyectada: 2028-1" (the department's bag, PROXIMO). The
 * last period taught is secondary (agreed 2026-10-29): see lastOfferedLine. */
export function offeringDates(c: Pick<Course, "lastOfferedTerm" | "nextOfferingTerm" | "offeringProjection">): string | null {
  return projectionText({ projection: c.offeringProjection ?? null, nextOfferingTerm: c.nextOfferingTerm ?? null, frequency: null });
}
export function lastOfferedLine(c: Pick<Course, "lastOfferedTerm">): string | null {
  return c.lastOfferedTerm ? `Última vez dictada: ${termShort(c.lastOfferedTerm)}` : null;
}

/** Where the requirements shown come from (lib/requirementResolve.ts priority). */
function sourceLine(course: Course, term: string): string | null {
  switch (course.prereqSource) {
    case "api":
      return `Requisitos según la oferta oficial de ${termShort(term)}.`;
    case "document":
      return "Requisitos según el documento del programa (no hay datos de la oferta en línea para este periodo).";
    case "registro":
      return `Requisitos según Registro${course.prereqSourceTerm ? ` (${termShort(course.prereqSourceTerm)})` : ""}: este curso no tiene datos en la oferta de ${termShort(term)}.`;
    case "api-history":
      return `Requisitos según la oferta oficial de ${termShort(course.prereqSourceTerm ?? "")}, la última vez que se dictó.`;
    default:
      return null;
  }
}

function seatsText(seats: [number, number] | undefined): string {
  if (!seats) return "";
  const [min, max] = seats;
  if (max <= 0) return " · sin cupos libres";
  const lo = Math.max(0, min);
  return lo === max ? ` · ${max} cupos libres` : ` · ${lo}–${max} cupos libres`;
}

interface Props {
  course: Course | null;
  allCourses: Course[];
  catalogCodes: Set<string>;
  mode: "explore" | "progress";
  status: AvailabilityStatus | null;
  gateReasons: string[];
  directDependentIds: string[];
  chainExtraCount: number;
  approved: Set<string>;
  isPlanned: boolean;
  plannable: boolean;
  /** cart ids and credits(A), for the elective picker's "Puedes tomarla" */
  cart: Set<string>;
  approvedCredits: number;
  /** missing requirements when adding to the cart anyway ("Ojo: no has aprobado …") */
  planWarning: string[];
  /** the course API is down: no cart (see useOfertaStatus) */
  planningBlocked?: boolean;
  offering: OfferingBadge | undefined;
  term: string;
  mihorarioUrl: string;
  electives: ElectiveDTO[];
  programCode: string;
  assignment: ElectiveAssignment | undefined;
  attestationsMet: Set<string>;
  onToggleAttestation: (id: string) => void;
  onAssignElective: (slotId: string, a: ElectiveAssignment | null) => void;
  onToggleApproved: (id: string) => void;
  onTogglePlanned: (id: string, term: string | null) => void;
  onOpenBasket: (id: string) => void;
  onSelectCourse: (id: string) => void;
  onCollapse: () => void;
  onClose: () => void;
  /** the elective bag (lib/electiveBag.ts) — for the 2-credit ELECTIVA boxes */
  bag?: BagItem[];
  bagLayout?: BagLayout;
  isBox?: boolean;
  boxOccupants?: string[];
  onBagAdd?: (item: Omit<BagItem, "key"> & { key?: string }, as: "planned" | "approved") => void;
  onBagRemove?: (key: string) => void;
  bagState?: (key: string) => "approved" | "planned" | "chosen";
  /** code → name for requirements outside the plan */
  codeNames?: Record<string, string>;
}

export default function SidePanel({
  course,
  allCourses,
  catalogCodes,
  mode,
  status,
  gateReasons,
  directDependentIds,
  chainExtraCount,
  approved,
  isPlanned,
  plannable,
  cart,
  approvedCredits,
  planWarning,
  planningBlocked = false,
  offering,
  term,
  mihorarioUrl,
  electives,
  programCode,
  assignment,
  attestationsMet,
  onToggleAttestation,
  onAssignElective,
  onToggleApproved,
  onTogglePlanned,
  onOpenBasket,
  onSelectCourse,
  onCollapse,
  onClose,
  bag,
  bagLayout,
  isBox = false,
  boxOccupants = [],
  onBagAdd,
  onBagRemove,
  bagState,
  codeNames,
}: Props) {
  if (!course) {
    return (
      <aside className={`${styles.panel} ${styles.panelEmpty}`}>
        <p>Selecciona un curso en el mapa para ver sus detalles.</p>
      </aside>
    );
  }

  const kind = course.placeholderKind ?? "";
  const isEnglishReq = kind === "REQING";
  const isCbuSlot = kind === "CBU";
  const isCleSlot = kind === "CLE";
  const isElectiveSlot = course.isPlaceholder && (course.type === "electiva" || ELECTIVE_SLOT_KINDS.has(kind));
  const group = groupOf(course);
  const title = toSentenceCase(course.name);

  const link = mihorarioUrl
    ? `${mihorarioUrl}${mihorarioUrl.includes("?") ? "&" : "?"}nameInput=${encodeURIComponent(course.codeNormalized)}`
    : null;

  if (isEnglishReq) {
    const attId = course.requirementAttestationId ?? "";
    const met = attId ? attestationsMet.has(attId) : false;
    return (
      <aside className={styles.panel}>
        <div className={styles.panelHeader}>
          <button className={styles.panelCollapse} onClick={onCollapse} aria-label="Ocultar panel"><ChevronRightIcon /></button>
          <button className={styles.panelClose} onClick={onClose} aria-label="Cerrar"><CloseIcon /></button>
          <div className={styles.panelContext}>
            <span className={styles.panelSwatch} style={{ background: "var(--t-req)" }} />
            Requisito de grado
          </div>
          <h2 className={styles.panelTitle}>{title}</h2>
        </div>
        <div className={styles.panelBody}>
          {mode === "progress" && attId && (
            <div className={styles.statusBanner} style={met ? { background: "#dcfce7", color: "#166534" } : { background: "#fef3c7", color: "#92400e" }}>
              {met ? "Cumplido" : "Pendiente"}
            </div>
          )}
          {course.requirementDescription && <p style={{ fontSize: 13, marginTop: 12 }}>{course.requirementDescription}</p>}
          {course.requirementInfoUrl && (
            <a href={course.requirementInfoUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 6, marginTop: 8 }}>
              En qué consiste y cómo cumplirlo <ExternalIcon size={12} />
            </a>
          )}
        </div>
        {mode === "progress" && attId && (
          <div className={styles.panelFooter}>
            <button className={styles.btnPrimary} onClick={() => onToggleAttestation(attId)}>
              {met ? "Marcar como pendiente" : "Marcar como cumplido"}
            </button>
          </div>
        )}
      </aside>
    );
  }

  return (
    <aside className={styles.panel} data-tour="panel">
      <div className={styles.panelHeader}>
        <button className={styles.panelCollapse} onClick={onCollapse} aria-label="Ocultar panel"><ChevronRightIcon /></button>
        <button className={styles.panelClose} onClick={onClose} aria-label="Cerrar"><CloseIcon /></button>
        <div className={styles.panelContext}>
          <span className={styles.panelSwatch} style={{ background: groupColor(group) }} />
          {TYPE_LABEL[course.type]} · Semestre {course.semester}
        </div>
        <h2 className={styles.panelTitle}>{title}</h2>
        <div className={styles.panelMeta}>
          <span className={styles.panelMetaCode}>{course.code}</span>
          <span>{course.credits} créditos</span>
        </div>
      </div>

      <div className={styles.panelBody}>
        {mode === "progress" && gateReasons.length > 0 && (
          <div className={styles.gateBox}>
            <h3>Reglas del plan por cumplir</h3>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
              {gateReasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        )}

        {!course.isPlaceholder && (
          <ChainMiniature
            course={course}
            allCourses={allCourses}
            directDependentIds={directDependentIds}
            chainExtraCount={chainExtraCount}
            mode={mode}
            approved={approved}
            onSelect={onSelectCourse}
          />
        )}

        {!course.isPlaceholder && (() => {
          // `offering === undefined` means pairing never ran/confirmed anything
          // for this course — that's a different, honest state from "we asked
          // the live API and it said zero sections this term" (offered: false).
          // Conflating them used to render both as the same grey "No se dicta"
          // box, which is a lie for the former case.
          const offerState: "offered" | "not_offered" | "unknown" | "sync_failed" =
            offering === undefined
              ? "unknown"
              : offering.syncFailed
                ? "sync_failed"
                : offering.offered
                  ? "offered"
                  : "not_offered";
          const styleKey =
            offerState === "sync_failed" ? styles.stale
              : offerState === "offered" ? styles.on
                : offerState === "unknown" ? styles.unknown
                  : styles.off;
          const label =
            offerState === "sync_failed"
              ? "Sin datos de oferta"
              : offerState === "offered"
                ? `Se dicta este periodo · ${termShort(term)}`
                : offerState === "unknown"
                  ? "Sin verificar en la oferta en línea"
                  : `No se dicta en ${termShort(term)}`;
          return (
            <div className={`${styles.offerBox} ${styleKey}`}>
              <div className={styles.offerLine}>
                <span className={`${styles.offerDot} ${styleKey}`} />
                {label}
              </div>
              {offerState === "offered" && offering!.source !== "archivo" && (
                <div className={styles.offerDetail}>
                  {offering!.sectionCount} sección(es)
                  {seatsText(offering!.seatsAvailable)}
                </div>
              )}
              {offering?.source === "archivo" && (
                <div className={styles.offerDetail}>Según la carga del departamento (los horarios salen en la oferta en línea).</div>
              )}
              {offerState === "unknown" && (
                <div className={styles.offerDetail}>
                  No pudimos confirmar si se dicta este periodo — revisa directamente.
                </div>
              )}
              {offeringDates(course) && <div className={styles.offerDetail}>{offeringDates(course)}</div>}
              {lastOfferedLine(course) && (
                <details className={styles.offerMore}>
                  <summary>Más detalles</summary>
                  {lastOfferedLine(course)} (según los datos de Registro disponibles).
                </details>
              )}
              {link && (
                <a href={link} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 8, fontSize: 12, fontWeight: 600, color: "var(--accent)" }}>
                  Ver secciones en Mi Horario <ExternalIcon size={12} />
                </a>
              )}
            </div>
          );
        })()}

        {!course.isPlaceholder && (
          <div className={styles.sectionGap}>
            <RequirementTree
              course={course}
              allCourses={allCourses}
              catalogCodes={catalogCodes}
              mode={mode}
              approved={approved}
              onSelectCourse={onSelectCourse}
              approvedCredits={approvedCredits}
              codeNames={codeNames}
            />
            {course.sectionNote && (
              <p className={styles.sectionNote} role="note">
                {course.sectionNote} Revisa la sección que vas a inscribir.
              </p>
            )}
            {sourceLine(course, term) && <p className={styles.requirementSource}>{sourceLine(course, term)}</p>}
          </div>
        )}

        {!course.isPlaceholder && (course.coreqExternal.length > 0 || course.coreqCourseIds.length > 0) && (
          <p className={styles.secondaryLine}>
            <strong>Correquisitos</strong>{" "}
            {course.coreqExternal.length > 0
              ? course.coreqExternal.map((c) => spaceCode(c)).join(", ")
              : course.coreqCourseIds.map((id) => allCourses.find((c) => c.id === id)?.code).filter(Boolean).join(", ")}
            {" · debes inscribirlos al tiempo"}
          </p>
        )}

        {!course.isPlaceholder && restrictionFor(course, programCode) && (
          <div className={styles.gateBox}>
            <h3>Registro la limita</h3>
            <p style={{ margin: 0, fontSize: 12.5 }}>Solo para: {restrictionFor(course, programCode)}. Con tu plan no la puedes inscribir.</p>
          </div>
        )}

        {course.restrictions && course.restrictions.length > 0 && (
          <div className={styles.sectionGap}>
            <span className={styles.sectionHeading}>Restricciones</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {course.restrictions.map((r, i) => (
                <span key={i} className={styles.chipMini}>
                  {r.ind.toUpperCase().includes("EXCLU") ? "No aplica: " : "Solo: "}
                  {r.desc.join(", ")}
                </span>
              ))}
            </div>
          </div>
        )}

        {course.description && <DescriptionBlock text={course.description} />}

        {isElectiveSlot && isEfiSlot(course) && (
          <div className={styles.slotPanelSection}>
            <EngineeringElectivePicker
              term={term}
              mode={mode}
              assignment={assignment}
              slotCredits={course.credits}
              onAssign={(a) => onAssignElective(course.id, a)}
            />
          </div>
        )}

        {isElectiveSlot && !isEfiSlot(course) && (
          <div className={styles.slotPanelSection}>
            <ElectivePicker
              electives={electives}
              programCode={programCode}
              slotLabel={course.placeholderLabel || course.code}
              term={term}
              mihorarioUrl={mihorarioUrl}
              mode={mode}
              assignment={assignment}
              slotCredits={course.credits}
              integradorOnly={kind === "CI"}
              onAssign={(a) => onAssignElective(course.id, a)}
              allCourses={allCourses}
              approved={approved}
              catalogCodes={catalogCodes}
              onSelectCourse={onSelectCourse}
              cart={cart}
              approvedCredits={approvedCredits}
              slot={course}
              codeNames={codeNames}
              bag={
                isBox && bag && bagLayout && onBagAdd && onBagRemove && bagState
                  ? {
                      items: bag,
                      layout: bagLayout,
                      occupants: boxOccupants,
                      state: bagState,
                      onAdd: onBagAdd,
                      onRemove: onBagRemove,
                      planningBlocked,
                      planLabel: nextTermShort(),
                    }
                  : undefined
              }
            />
          </div>
        )}

        {isCbuSlot && (
          <div className={styles.sectionGap} style={{ borderLeft: "3px solid var(--t-cbu)", paddingLeft: 10 }}>
            <h3>Oferta de CBU</h3>
            <p style={{ fontSize: 12.5, color: "var(--muted)" }}>Elige un Ciclo Básico Uniandino vigente que aún no hayas cursado.</p>
            <div className={styles.cbuRules}>
              <strong>Ojo con la combinación de CBU (5 en total)</strong>
              <ul>
                <li>1 CBU Colombia</li>
                <li>2 CBU de áreas diferentes</li>
                <li>2 CBU libres</li>
              </ul>
              <a href={CBU_RULES_URL} target="_blank" rel="noopener noreferrer">
                Ver las reglas completas (transición de CBU) →
              </a>
            </div>
            <a href={CBU_OFERTA_URL} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", fontSize: 12.5, fontWeight: 600 }}>
              Ver la oferta de CBU →
            </a>
          </div>
        )}

        {isCleSlot && (
          <div className={styles.sectionGap} style={{ borderLeft: "3px solid var(--t-req)", paddingLeft: 10 }}>
            <h3>Curso de libre elección</h3>
            <p style={{ fontSize: 12.5, color: "var(--muted)" }}>
              Puedes completarlo con el curso que quieras: un curso de cualquier departamento de Uniandes, un deporte,
              un curso de un crédito… incluso varios cursos pequeños que sumen los créditos.
            </p>
            <p style={{ fontSize: 12.5, color: "var(--muted)" }}>
              Aquí no lo agregas a la canasta: solo lo <strong>marcas como visto</strong> cuando lo completes. Sus créditos
              cuentan para tus créditos aprobados totales, pero no para las bolsas de electivas.
            </p>
            <a href={OFERTA_CURSOS_URL} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", fontSize: 12.5, fontWeight: 600 }}>
              Explorar la oferta de cursos →
            </a>
          </div>
        )}
      </div>

      <div className={styles.panelFooter}>
        {mode === "explore" ? (
          <button className={styles.btnPrimary} onClick={() => onToggleApproved(course.id)}>
            <CheckIcon />
            {approved.has(course.id) ? "Desmarcar aprobada" : "Marcar aprobada"}
          </button>
        ) : approved.has(course.id) ? (
          <button className={styles.btnPrimary} onClick={() => onToggleApproved(course.id)}>
            Desmarcar
          </button>
        ) : (
          <>
            {/* Mi avance: real courses and CBU slots can go in the basket;
                every course and slot can be marked as seen, locked or not
                (homologaciones, cursos vistos fuera del orden sugerido). */}
            {!course.isPlaceholder && planWarning.length > 0 && gateReasons.length === 0 && !isPlanned && (
              <div className={styles.planWarn} role="alert">
                <span className={styles.planWarnIcon} aria-hidden>
                  <svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 3 2 21h20L12 3z" fill="currentColor" /><path d="M12 10v5M12 17.5v.5" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" /></svg>
                </span>
                <span>
                  <strong>Ojo: no has aprobado {planWarning.join(", ")}.</strong> Puedes agregarla igual (por ejemplo, si
                  tienes una homologación); te lo recordaremos al revisar tu canasta.
                </span>
              </div>
            )}
            {isBox && boxOccupants.length === 0 && (
              <p className={styles.secondaryLine} style={{ margin: 0 }}>
                Elige arriba la electiva que quieres agregar a tu canasta: la canasta guarda la materia, no la casilla.
              </p>
            )}
            {(!course.isPlaceholder || isCbuSlot || (isElectiveSlot && !isBox && !!assignment)) && (
              <button
                className={`${styles.btnPrimary} ${styles.btnFullRow}`}
                disabled={planningBlocked || (!isPlanned && (gateReasons.length > 0 || !plannable))}
                title={
                  !isPlanned && gateReasons.length > 0
                    ? gateReasons.join(" · ")
                    : !isPlanned && !plannable
                      ? "Aún no cumples los prerrequisitos (vistos + planeados)"
                      : undefined
                }
                onClick={() => onTogglePlanned(course.id, isPlanned ? null : nextTermCode())}
              >
                {!isPlanned && plannable && gateReasons.length === 0 && <BasketIcon size={15} />}
                {planningBlocked
                  ? "Canasta no disponible (oferta caída)"
                  : isPlanned
                  ? "Quitar de la canasta"
                  : gateReasons.length > 0
                    ? "Aún bloqueado"
                    : plannable
                      ? `Agregar a mi canasta · ${nextTermShort()}`
                      : "Requiere cursos previos"}
              </button>
            )}
            <button
              className={!course.isPlaceholder || isCbuSlot || (isElectiveSlot && !isBox && !!assignment) ? styles.btnGhostFooter : styles.btnPrimary}
              onClick={() => onToggleApproved(course.id)}
            >
              <CheckIcon />
              {isBox && boxOccupants.length === 0 ? "Marcar como vista (sin especificar)" : isBox ? "Marcar lo de esta casilla como visto" : "Marcar como vista"}
            </button>
          </>
        )}
        {!course.isPlaceholder && link && (
          <a href={link} target="_blank" rel="noopener noreferrer" className={styles.btnGhostFooter}>
            Ver secciones <ExternalIcon size={13} />
          </a>
        )}
        {isPlanned && mode === "progress" && (
          <button type="button" className={`${styles.btnGhostFooter} ${styles.btnFullRow}`} onClick={() => onOpenBasket(course.id)}>
            <BasketIcon size={14} /> Ver mi canasta y confirmar
          </button>
        )}
      </div>
    </aside>
  );
}
