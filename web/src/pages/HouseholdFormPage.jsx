import React, { useState, useEffect, useMemo } from "react";
import { printRow, sortMembersForPrint } from "@bhc/shared";
import { store, engine } from "@/sync/instance";
import { newHouseholdChange } from "@/sync/ops";
import { findLocalDuplicate } from "@/sync/localData";
import { Button as UiButton } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { localISODate } from "../lib/utils.js";
import { Alert } from "../components/Alert.jsx";
import { Modal } from "../components/Modal.jsx";
import { FormSection } from "../components/Card.jsx";
import { Button, IconButton } from "../components/Button.jsx";
import { Input, FormGroup, FormGrid } from "../components/Form.jsx";
import { showToast } from "../components/Toast.jsx";
import { ChipGroup } from "../components/ChipGroup.jsx";
import { HouseholdNotice } from "../components/PrivacyNotice.jsx";
import {
  ZONES,
  RELATIONS_TO_HEAD,
  CIVIL_STATUSES,
  EDUCATION_LEVELS,
  RELIGIONS,
  MEDICAL_CONDITIONS,
  DISABILITY_TYPES,
  FP_METHODS,
  FP_STATUSES,
  WATER_SOURCES,
  TOILET_FACILITIES,
  PHILHEALTH_MEMBERSHIPS,
  PHILHEALTH_CATEGORIES,
  memberChip,
  CHIP_VAR,
} from "../constants.js";
import {
  Plus,
  Trash2,
  ChevronDown,
  CheckCircle2,
  Circle,
  UserCheck,
  AlertTriangle,
  Venus,
  Mars,
  Check,
} from "lucide-react";

/* ------------------------------------------------------------------ */
/* Validation mirrors the API zod schemas (api/src/schemas/*).         */
/* ------------------------------------------------------------------ */
const STEPS = [[1, "Household"], [2, "Members"], [3, "Details"], [4, "Review"]];
const IDENTITY_FIELDS = new Set(["last_name", "first_name", "middle_name", "relation_to_head", "relation_other", "birth_date", "sex"]);
/** Which wizard step shows the field behind a check key. */
const stepOfKey = (key) => {
  const m = key.match(/^members\.\d+\.(\w+)$/);
  if (key.startsWith("household.")) return 1;
  if (!m || IDENTITY_FIELDS.has(m[1])) return 2;
  return 3;
};
// Paper form columns shown on the review step (index in printRow): [index, label]
const REVIEW_FIELDS = [[6, "Relationship"], [7, "Date of birth"], [8, "Age"], [9, "Sex"], [10, "Civil status"], [11, "Education"], [12, "Religion"], [13, "Ethnicity"], [15, "PhilHealth ID"], [16, "Membership"], [17, "Category"], [18, "Medical history"], [19, "Risk group"], [20, "LMP"], [21, "Uses FP"], [22, "FP method"], [23, "FP status"], [26, "Occupation"]];
const DRAFT_KEY = "bhc_household_draft_v1";
const PHILHEALTH_RE = /^[0-9]{12}$/;
const MIN_DOB = "1900-01-01";

const initialMember = () => ({
  last_name: "",
  first_name: "",
  middle_name: "",
  relation_to_head: "HEAD",
  relation_other: "",
  birth_date: "",
  sex: "F",
  civil_status_code: "S",
  education_code: "HG",
  religion_code: "RC",
  religion_other: "",
  ethnic_group: "NON_IP",
  occupation: "",
  philhealth_id: "",
  philhealth_membership: "",
  philhealth_category: "",
  is_pregnant: false,
  lmp_date: "",
  uses_fp: false,
  fp_method_code: "",
  fp_method_other: "",
  fp_status_code: "",
  is_pwd: false,
  disability_type_code: "",
  medical_conditions: [],
  other_condition_specify: "",
});

const defaultHousehold = (assignedZoneIds) => {
  const now = new Date();
  // No household number here: the server assigns it when the household syncs (BUILD_PLAN.md 7.3).
  return {
    date_of_visit: localISODate(now),
    zone_id: assignedZoneIds.length > 0 ? assignedZoneIds[0] : 1,
    address_line: "",
    water_source_code: "LV3",
    toilet_facility_code: "P",
    is_4ps_household: false,
    fourps_household_id: "",
    reviewed_by_name: "",
    notice_given: false,
  };
};

const computeAge = (dob, ref) => {
  if (!dob) return null;
  const b = new Date(`${dob}T00:00:00`);
  if (Number.isNaN(b.getTime())) return null;
  let age = ref.getFullYear() - b.getFullYear();
  const m = ref.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && ref.getDate() < b.getDate())) age -= 1;
  return age >= 0 ? age : null;
};

const relationLabel = (code) =>
  RELATIONS_TO_HEAD.find((r) => r.code === code)?.label || code;

/** Build every validation check for the current form state. */
function collectChecks(household, members, todayStr) {
  const checks = [];
  const add = (key, ok, message, section = "hh") =>
    checks.push({ key, ok, message, section });

  add(
    "household.date_of_visit",
    Boolean(household.date_of_visit) && household.date_of_visit <= todayStr,
    "Date of visit is required and cannot be in the future.",
  );
  add(
    "household.notice_given",
    Boolean(household.notice_given),
    "Read the privacy notice to the household and tick Notice given.",
  );
  add(
    "household.zone_id",
    Boolean(household.zone_id),
    "Select a Zone / health zone.",
  );
  if (household.is_4ps_household) {
    add(
      "household.fourps_household_id",
      (household.fourps_household_id || "").trim().length > 0,
      "4Ps Household ID is required for 4Ps beneficiary households.",
    );
  }

  const headIdx = members
    .map((m, i) => (m.relation_to_head === "HEAD" ? i : -1))
    .filter((i) => i >= 0);
  if (headIdx.length === 0) {
    add(
      "members.0.relation_to_head",
      false,
      "Designate exactly one family member as HEAD.",
      "roster",
    );
  } else if (headIdx.length > 1) {
    headIdx
      .slice(1)
      .forEach((i) =>
        add(
          `members.${i}.relation_to_head`,
          false,
          `Member #${i + 1} is also marked HEAD — only one HEAD is allowed.`,
          "roster",
        ),
      );
  } else {
    add(`members.${headIdx[0]}.relation_to_head`, true, "", "roster");
  }

  members.forEach((m, i) => {
    const who =
      m.first_name || m.last_name
        ? `Member #${i + 1} (${[m.first_name, m.last_name].filter(Boolean).join(" ")})`
        : `Member #${i + 1}`;
    const at = (name) => `members.${i}.${name}`;

    add(
      at("last_name"),
      (m.last_name || "").trim().length > 0,
      `${who}: last name is required.`,
      "roster",
    );
    add(
      at("first_name"),
      (m.first_name || "").trim().length > 0,
      `${who}: first name is required.`,
      "roster",
    );
    const dob = m.birth_date || "";
    add(
      at("birth_date"),
      Boolean(dob) && dob >= MIN_DOB && dob <= todayStr,
      `${who}: birth date is required and must be between ${MIN_DOB} and today.`,
      "roster",
    );

    if (m.relation_to_head === "OTHER") {
      add(
        at("relation_other"),
        (m.relation_other || "").trim().length > 0,
        `${who}: specify the relation to the household head.`,
        "roster",
      );
    }
    if (m.religion_code === "OTH") {
      add(
        at("religion_other"),
        (m.religion_other || "").trim().length > 0,
        `${who}: specify the religion.`,
        "roster",
      );
    }
    const ph = (m.philhealth_id || "").trim();
    if (ph) {
      add(
        at("philhealth_id"),
        PHILHEALTH_RE.test(ph),
        `${who}: PhilHealth ID must be exactly 12 digits.`,
        "roster",
      );
    }
    if (m.sex === "F" && m.is_pregnant) {
      add(
        at("lmp_date"),
        Boolean(m.lmp_date) && m.lmp_date <= todayStr,
        `${who}: LMP date is required during pregnancy and cannot be in the future.`,
        "roster",
      );
    }
    if (m.sex === "F" && m.uses_fp) {
      add(
        at("fp_method_code"),
        Boolean(m.fp_method_code),
        `${who}: select a family planning method.`,
        "roster",
      );
      if (m.fp_method_code === "OTH") {
        add(
          at("fp_method_other"),
          (m.fp_method_other || "").trim().length > 0,
          `${who}: specify the family planning method.`,
          "roster",
        );
      }
    }
    if (m.is_pwd) {
      add(
        at("disability_type_code"),
        Boolean(m.disability_type_code),
        `${who}: select a disability type.`,
        "roster",
      );
    }
    if ((m.medical_conditions || []).includes("OTH")) {
      add(
        at("other_condition_specify"),
        (m.other_condition_specify || "").trim().length > 0,
        `${who}: specify the medical condition.`,
        "roster",
      );
    }
  });

  return checks;
}

export function HouseholdFormPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const assignedZoneIds = user?.zone_ids || [];
  const todayStr = useMemo(() => localISODate(), []);
  const ageRef = useMemo(() => new Date(`${todayStr}T00:00:00`), [todayStr]);

  /* Draft autosave (session only — cleared on submit, discard, or tab close). */
  const savedDraft = useMemo(() => {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (
        !d ||
        typeof d !== "object" ||
        !d.household ||
        !Array.isArray(d.members) ||
        d.members.length === 0
      )
        return null;
      return d;
    } catch {
      return null;
    }
  }, []);

  const [household, setHousehold] = useState(() => ({
    ...defaultHousehold(assignedZoneIds),
    ...(savedDraft ? savedDraft.household : {}),
  }));
  const [members, setMembers] = useState(() =>
    savedDraft
      ? savedDraft.members.map((m) => ({ ...initialMember(), ...m }))
      : [initialMember()],
  );
  const [draftRestored, setDraftRestored] = useState(Boolean(savedDraft));

  const [submitting, setSubmitting] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  /* After a save, show a confirmation with the next step instead of the form. */
  const [saved, setSaved] = useState(null);
  const [collapsed, setCollapsed] = useState({});
  const [removeIdx, setRemoveIdx] = useState(null);
  const [step, setStep] = useState(1);
  const [detailIdx, setDetailIdx] = useState(0);

  /* Autosave on every change while not submitting / after success. */
  useEffect(() => {
    if (submitting || success || saved) return;
    try {
      /* Keep a draft only once something has been typed in. */
      const touched =
        Boolean(household.address_line || household.reviewed_by_name) ||
        members.length > 1 ||
        members.some((m) => m.last_name || m.first_name || m.birth_date);
      if (!touched) {
        sessionStorage.removeItem(DRAFT_KEY);
        return;
      }
      sessionStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ household, members, savedAt: Date.now() }),
      );
    } catch {
      /* storage unavailable — form still works */
    }
  }, [household, members, submitting, success, saved]);

  /* Live validation state (mirrors what the server would reject). */
  const checks = useMemo(
    () => collectChecks(household, members, todayStr),
    [household, members, todayStr],
  );
  const failing = checks.filter((c) => !c.ok);
  const failMap = new Map(failing.map((c) => [c.key, c.message]));
  const hhDone = (() => {
    const s = checks.filter((c) => c.section === "hh");
    return s.length > 0 && s.every((c) => c.ok);
  })();
  const rosterDone = (() => {
    const s = checks.filter((c) => c.section === "roster");
    return s.length > 0 && s.every((c) => c.ok);
  })();
  const ready = failing.length === 0;

  const bad = (key) => attempted && failMap.has(key);
  const errFor = (key) => (attempted ? failMap.get(key) : undefined);
  const invalidCls = (key) => (bad(key) ? "invalid" : "");

  const focusField = (key) => {
    setStep(stepOfKey(key));
    /* Auto-expand a collapsed member card so its field can receive focus. */
    const m = key.match(/^members\.(\d+)\./);
    if (m) {
      const i = Number(m[1]);
      setCollapsed((prev) => (prev[i] ? { ...prev, [i]: false } : prev));
    }
    window.setTimeout(() => {
      const el = document.querySelector(`[data-field="${key}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => {
        try {
          el.focus({ preventScroll: true });
        } catch {
          /* non-focusable */
        }
      }, 250);
    }, 140);
  };

  const handleHouseholdChange = (field, value) =>
    setHousehold((prev) => ({ ...prev, [field]: value }));
  const handleMemberChange = (index, field, value) =>
    setMembers((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  const handleConditionToggle = (memberIndex, conditionCode) =>
    setMembers((prev) => {
      const updated = [...prev];
      const current = updated[memberIndex].medical_conditions || [];
      updated[memberIndex].medical_conditions = current.includes(conditionCode)
        ? current.filter((c) => c !== conditionCode)
        : [...current, conditionCode];
      return updated;
    });
  const handleSexChange = (index, sex) =>
    setMembers((prev) => {
      const updated = [...prev];
      const m = { ...updated[index] };
      if (m.sex === sex) return prev;
      m.sex = sex;
      if (sex === "M") {
        m.is_pregnant = false;
        m.lmp_date = "";
        m.uses_fp = false;
        m.fp_method_code = "";
        m.fp_method_other = "";
        m.fp_status_code = "";
      }
      updated[index] = m;
      return updated;
    });

  const addMember = () => {
    const newIndex = members.length;
    const newM = initialMember();
    newM.relation_to_head = members.some((m) => m.relation_to_head === "HEAD")
      ? "DAUGHTER"
      : "HEAD";
    setMembers((prev) => [...prev, newM]);
    setCollapsed((prev) => ({ ...prev, [newIndex]: false }));
    window.setTimeout(() => {
      document
        .getElementById(`member-card-${newIndex}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  };

  const toggleMember = (i) =>
    setCollapsed((prev) => ({ ...prev, [i]: !prev[i] }));

  /** Swap roles with the current head instead of leaving two heads behind. */
  const setAsHead = (index) =>
    setMembers((prev) => {
      const headIdx = prev.findIndex((m) => m.relation_to_head === "HEAD");
      const selected = prev[index];
      if (headIdx === index) return prev;
      return prev.map((m, i) => {
        if (i === index)
          return { ...m, relation_to_head: "HEAD", relation_other: "" };
        if (i === headIdx) {
          const takesOther = selected.relation_to_head === "OTHER";
          return {
            ...m,
            relation_to_head: selected.relation_to_head,
            relation_other: takesOther ? selected.relation_other : "",
          };
        }
        return m;
      });
    });

  const memberDisplay = (i) => {
    const m = members[i];
    if (!m) return "this member";
    return m.first_name || m.last_name
      ? `${m.last_name || ""}, ${m.first_name || ""}`.replace(/^,\s*/, "")
      : `Member #${i + 1}`;
  };

  const confirmRemove = () => {
    const i = removeIdx;
    setRemoveIdx(null);
    if (i === null) return;
    if (members.length <= 1) {
      setError("A household must contain at least one member.");
      return;
    }
    setMembers((prev) => prev.filter((_, k) => k !== i));
    setCollapsed((prev) => {
      const next = {};
      Object.entries(prev).forEach(([k, v]) => {
        const kk = Number(k);
        if (kk < i) next[kk] = v;
        else if (kk > i) next[kk - 1] = v;
      });
      return next;
    });
    showToast({
      type: "info",
      message: `Member #${i + 1} removed from the roster.`,
    });
  };

  const discardDraft = () => {
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      /* ignore */
    }
    setHousehold(defaultHousehold(assignedZoneIds));
    setMembers([initialMember()]);
    setCollapsed({});
    setAttempted(false);
    setDraftRestored(false);
    setError("");
    setSuccess("");
    showToast({
      type: "info",
      message: "Draft discarded — starting a fresh household form.",
    });
  };

  const dupWith = (i) => {
    const m = members[i];
    const first = (m.first_name || "").trim().toLowerCase();
    const last = (m.last_name || "").trim().toLowerCase();
    if (!first || !last || !m.birth_date) return null;
    const idx = members.findIndex(
      (x, k) =>
        k !== i &&
        (x.first_name || "").trim().toLowerCase() === first &&
        (x.last_name || "").trim().toLowerCase() === last &&
        x.birth_date === m.birth_date,
    );
    return idx >= 0 ? idx : null;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const issues = collectChecks(household, members, todayStr).filter(
      (c) => !c.ok,
    );
    setAttempted(true);
    if (issues.length > 0) {
      showToast({
        type: "danger",
        message: `Please fix ${issues.length} issue${issues.length === 1 ? "" : "s"} before saving.`,
      });
      focusField(issues[0].key);
      return;
    }
    setError("");
    setSuccess("");
    setSubmitting(true);
    try {
      const cleanedMembers = members.map((m) => {
        const payload = {
          last_name: m.last_name.trim(),
          first_name: m.first_name.trim(),
          middle_name: m.middle_name ? m.middle_name.trim() : null,
          relation_to_head: m.relation_to_head,
          relation_other:
            m.relation_to_head === "OTHER" ? m.relation_other.trim() : null,
          birth_date: m.birth_date,
          sex: m.sex,
          civil_status_code: m.civil_status_code,
          education_code: m.education_code,
          religion_code: m.religion_code || null,
          religion_other:
            m.religion_code === "OTH" ? m.religion_other.trim() : null,
          ethnic_group: m.ethnic_group || null,
          occupation: m.occupation ? m.occupation.trim() : null,
          philhealth_id: m.philhealth_id ? m.philhealth_id.trim() : null,
          philhealth_membership: m.philhealth_membership || null,
          philhealth_category:
            m.philhealth_membership === "MEMBER" && m.philhealth_category
              ? m.philhealth_category
              : null,
          is_pregnant: m.sex === "F" ? Boolean(m.is_pregnant) : false,
          lmp_date: m.sex === "F" && m.is_pregnant ? m.lmp_date : null,
          uses_fp: m.sex === "F" ? Boolean(m.uses_fp) : null,
          fp_method_code: m.sex === "F" && m.uses_fp ? m.fp_method_code : null,
          fp_method_other:
            m.sex === "F" && m.uses_fp && m.fp_method_code === "OTH"
              ? m.fp_method_other.trim()
              : null,
          fp_status_code: m.sex === "F" && m.uses_fp ? m.fp_status_code : null,
          is_pwd: Boolean(m.is_pwd),
          disability_type_code: m.is_pwd ? m.disability_type_code : null,
        };
        payload.medical_conditions = (m.medical_conditions || []).map(
          (code) => ({
            condition_code: code,
            other_specify:
              code === "OTH"
                ? m.other_condition_specify
                  ? m.other_condition_specify.trim()
                  : "Other"
                : null,
          }),
        );
        return payload;
      });
      const body = {
        date_of_visit: household.date_of_visit,
        zone_id: parseInt(household.zone_id, 10),
        address_line: household.address_line
          ? household.address_line.trim()
          : null,
        water_source_code: household.water_source_code || null,
        toilet_facility_code: household.toilet_facility_code || null,
        is_4ps_household: Boolean(household.is_4ps_household),
        fourps_household_id:
          household.is_4ps_household && household.fourps_household_id
            ? household.fourps_household_id.trim()
            : null,
        reviewed_by_name: household.reviewed_by_name
          ? household.reviewed_by_name.trim()
          : null,
        notice_given_on: household.notice_given ? household.date_of_visit : null,
        members: cleanedMembers,
      };
      // Save on the phone first. The sync worker sends it when a connection is available (BUILD_PLAN.md 7.4).
      const { members: newMembers, ...householdFields } = body;
      const onPhone = await store.listResidents();
      for (const m of newMembers) {
        const dup = findLocalDuplicate(onPhone, m);
        if (dup) throw new Error(`${m.first_name} ${m.last_name} (born ${m.birth_date}) is already saved on this phone. Open that household instead of adding them again.`);
      }
      const change = newHouseholdChange(householdFields, newMembers);
      await store.commitChange(change);
      await engine.refresh();
      engine.run();
      const res = { household_no: change.households[0].household_no, members: newMembers };
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        /* ignore */
      }
      setDraftRestored(false);
      setSaved({
        household_no: res.household_no,
        zone_id: household.zone_id,
        members: res.members || cleanedMembers,
      });
      setHousehold(defaultHousehold(assignedZoneIds));
      setMembers([initialMember()]);
      setCollapsed({});
      setAttempted(false);
      setStep(1);
      setDetailIdx(0);
      window.scrollTo(0, 0);
      showToast({
        type: "success",
        message: "Household saved on phone",
      });
    } catch (err) {
      setError(err.message || "Failed to save household profile.");
      showToast({
        type: "danger",
        message: "Failed to save household profile.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  /* Field helpers: plain functions (not components) so inputs keep focus. */
  const memberText = (index, name, label, { required, placeholder, maxLength = 100, className = "", inputMode, code } = {}) => {
    const key = `members.${index}.${name}`;
    return (
      <FormGroup label={label} required={required} error={errFor(key)} className={className}>
        <Input
          type="text"
          maxLength={maxLength}
          inputMode={inputMode}
          placeholder={placeholder}
          className={`${invalidCls(key)} ${code ? "code" : ""}`}
          data-field={key}
          aria-invalid={bad(key) || undefined}
          value={members[index][name]}
          onChange={(e) => handleMemberChange(index, name, e.target.value)}
          required={required}
        />
      </FormGroup>
    );
  };

  // Coded fields are chip grids with the paper codes (BUILD_PLAN.md 5.4). Per-field look:
  const printFace = (it) => it.print_code;
  const CHIP_LOOK = {
    relation_to_head: { face: printFace },
    religion_code: { face: printFace, showSub: false, columns: 2 },
    philhealth_membership: { face: printFace, columns: 2 },
    philhealth_category: { face: printFace, columns: 2 },
    disability_type_code: { columns: 2 },
  };
  const memberSelect = (index, name, label, options, { required, className = "span-3" } = {}) => {
    const key = `members.${index}.${name}`;
    return (
      <ChipGroup
        key={key}
        name={key}
        label={label}
        items={options}
        value={members[index][name] || ""}
        onChange={(code) => handleMemberChange(index, name, code)}
        required={required}
        allowClear={!required}
        error={errFor(key)}
        className={className}
        {...(CHIP_LOOK[name] || {})}
      />
    );
  };

  const memberName = (m, i) =>
    m.first_name || m.last_name
      ? `${m.last_name || ""}, ${m.first_name || ""}`.replace(/^,\s*/, "").replace(/,\s*$/, "")
      : `Member ${i + 1}`;

  const zoneName = ZONES.find((z) => String(z.id) === String(household.zone_id))?.name || "No zone";
  const hhIssues = failing.filter((c) => c.section === "hh");
  const rosterIssues = failing.filter((c) => c.section === "roster");

  const goStep = (n) => { setStep(n); window.scrollTo(0, 0); };
  const handleNext = () => {
    const here = failing.filter((c) => stepOfKey(c.key) === step);
    if (here.length > 0) {
      setAttempted(true);
      showToast({ type: "danger", message: `Please fix ${here.length} issue${here.length === 1 ? "" : "s"} before going on.` });
      focusField(here[0].key);
      return;
    }
    goStep(step + 1);
  };
  const di = Math.min(detailIdx, members.length - 1);
  const asPrint = (m) => ({
    ...m,
    medical_conditions: (m.medical_conditions || []).map((code) => ({ condition_code: code, other_specify: m.other_condition_specify })),
  });
  // Only built on the review step.
  const reviewHh = step === 4 ? printRow(household, asPrint(members[0] || {}), todayStr) : [];
  const reviewRows = step === 4
    ? sortMembersForPrint(members.map((m, i) => ({ ...asPrint(m), _i: i }))).map((m) => ({ i: m._i, row: printRow(household, m, todayStr) }))
    : [];

  if (saved) {
    const savedZone = ZONES.find((z) => String(z.id) === String(saved.zone_id))?.name || "";
    const relLabel = (code) => RELATIONS_TO_HEAD.find((r) => r.code === code)?.label || code;
    return (
      <div className="page-stack">
        <section className="saved-card" aria-live="polite">
          <span className="saved-check" aria-hidden="true"><Check size={26} strokeWidth={3} /></span>
          <p className="saved-kicker">Household saved on phone</p>
          <h1 className="saved-title code">{saved.household_no}</h1>
          <p className="saved-sub">
            {saved.members.length} {saved.members.length === 1 ? "member" : "members"} added to {savedZone}.
            It sends to the server when a connection is available. Anyone who is a senior citizen, under five, pregnant or a person with disability is now on that list.
          </p>
          <ul className="saved-members">
            {saved.members.map((m, i) => (
              <li key={m.id || i}>
                <strong>{m.last_name}, {m.first_name}</strong>
                <span>{relLabel(m.relation_to_head)}</span>
              </li>
            ))}
          </ul>
          <div className="saved-actions">
            <Button variant="primary" size="lg" onClick={() => setSaved(null)}>Add next household</Button>
            <Button variant="secondary" size="lg" onClick={() => navigate(`/residents?zone=${saved.zone_id}`)}>See {savedZone} residents</Button>
          </div>
          <button type="button" className="link-btn saved-home" onClick={() => navigate("/")}>Back to home</button>
        </section>
      </div>
    );
  }

  return (
    <div className="page-stack">
      <div className="page-header">
        <div>
          <h1 className="sr-only">Add household</h1>
          <p className="page-subtitle">
            Household first, then each member. Your draft stays until you close this tab.
          </p>
        </div>
      </div>

      {draftRestored && !success && (
        <Alert
          type="info"
          onClose={() => setDraftRestored(false)}
          message={
            <span>
              Your unsaved draft from this session was restored.{" "}
              <button type="button" className="link-btn" onClick={discardDraft}>
                Discard it and start over
              </button>
            </span>
          }
        />
      )}
      <Alert type="danger" message={error} onClose={() => setError("")} />
      <Alert type="success" message={success} onClose={() => setSuccess("")} />

      <form
        className="w-full"
        onSubmit={(e) => { if (step < 4) { e.preventDefault(); handleNext(); } else { handleSubmit(e); } }}
        noValidate
        data-encode-wizard
        data-step={step}
      >
        <nav aria-label="Steps" className="mb-5">
          <ol className="grid grid-cols-4">
            {STEPS.map(([n, name]) => {
              const issues = failing.filter((c) => stepOfKey(c.key) === n).length;
              const current = step === n;
              const toFix = attempted && issues > 0;
              return (
                <li key={n} className="relative">
                  {n > 1 && <span aria-hidden="true" className={`absolute right-1/2 top-5 h-0.5 w-full ${step >= n ? "bg-[var(--emerald)]" : "bg-border"}`} />}
                  <button
                    type="button"
                    onClick={() => goStep(n)}
                    aria-current={current ? "step" : undefined}
                    aria-label={`${n}. ${name}${toFix ? `, ${issues} to fix` : ""}`}
                    className="relative z-10 flex min-h-16 w-full flex-col items-center gap-1 pt-1 text-[0.8125rem]"
                  >
                    <span className={`flex h-8 w-8 items-center justify-center rounded-full border-2 border-solid font-bold ${current ? "border-primary bg-primary text-primary-foreground" : step > n ? "border-[var(--emerald)] bg-[var(--emerald)] text-white" : "border-border bg-background text-foreground"}`}>{n}</span>
                    <span className="sr-only">. </span>
                    <span className={current ? "font-bold text-primary" : ""}>{name}</span>
                    {toFix && <span className="font-bold text-destructive">{issues} to fix</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {step === 1 && (
          <section aria-labelledby="step-title" className="space-y-4">
            <h2 id="step-title" className="text-xl font-bold">Household</h2>
            <section className="form-panel space-y-3" aria-labelledby="notice-h" data-privacy-step>
              <h3 id="notice-h" className="text-lg font-bold">Read this to the household first</h3>
              <HouseholdNotice />
              <label className="flex min-h-12 items-center gap-3 font-bold">
                <input type="checkbox" className="h-6 w-6" data-field="household.notice_given" checked={Boolean(household.notice_given)} onChange={(e) => handleHouseholdChange("notice_given", e.target.checked)} />
                Notice given{household.notice_given && household.date_of_visit ? ` on ${household.date_of_visit}` : ""}
              </label>
              {errFor("household.notice_given") && <p role="alert" className="font-bold text-destructive">{errFor("household.notice_given")}</p>}
            </section>
            <p>Where the family lives, and the water and toilet facilities.</p>
            <FormGrid cols={3} className="form-panel">
              <FormGroup label="Date of visit" required error={errFor("household.date_of_visit")}>
                <Input
                  type="date"
                  max={todayStr}
                  className={invalidCls("household.date_of_visit")}
                  data-field="household.date_of_visit"
                  aria-invalid={bad("household.date_of_visit") || undefined}
                  value={household.date_of_visit}
                  onChange={(e) => handleHouseholdChange("date_of_visit", e.target.value)}
                  required
                />
              </FormGroup>
              <FormGroup label="Zone" required error={errFor("household.zone_id")}>
                <select
                  className={`form-select ${invalidCls("household.zone_id")}`}
                  data-field="household.zone_id"
                  aria-invalid={bad("household.zone_id") || undefined}
                  value={household.zone_id}
                  onChange={(e) => handleHouseholdChange("zone_id", e.target.value)}
                  required
                >
                  {ZONES.map((z) => {
                    const isAssigned = assignedZoneIds.length === 0 || assignedZoneIds.includes(z.id);
                    return (
                      <option key={z.id} value={z.id} disabled={!isAssigned}>
                        {z.name}{!isAssigned ? " (not assigned to you)" : ""}
                      </option>
                    );
                  })}
                </select>
              </FormGroup>
              <FormGroup label="Address or landmark" className="span-2">
                <Input
                  type="text"
                  maxLength={200}
                  placeholder="House number, street, or nearby landmark"
                  value={household.address_line}
                  onChange={(e) => handleHouseholdChange("address_line", e.target.value)}
                />
              </FormGroup>
              <FormGroup label="Reviewed by">
                <Input
                  type="text"
                  maxLength={150}
                  placeholder="e.g. Maria Santos, RM"
                  value={household.reviewed_by_name}
                  onChange={(e) => handleHouseholdChange("reviewed_by_name", e.target.value)}
                />
              </FormGroup>
              <ChipGroup
                name="water_source_code" label="Water source" className="span-3" columns={2} allowClear
                items={WATER_SOURCES} face={printFace}
                value={household.water_source_code || ""}
                onChange={(code) => handleHouseholdChange("water_source_code", code)}
              />
              <ChipGroup
                name="toilet_facility_code" label="Toilet facility" className="span-3" columns={2} allowClear
                items={TOILET_FACILITIES} face={printFace}
                value={household.toilet_facility_code || ""}
                onChange={(code) => handleHouseholdChange("toilet_facility_code", code)}
              />
            </FormGrid>

            <div className="toggle-grid">
              <label className={`toggle-card ${household.is_4ps_household ? "on" : ""}`}>
                <input type="checkbox" checked={household.is_4ps_household} onChange={(e) => handleHouseholdChange("is_4ps_household", e.target.checked)} />
                <span><strong>4Ps beneficiary</strong><span>The household is registered with Pantawid Pamilya.</span></span>
              </label>
              {household.is_4ps_household && (
                <FormGroup label="4Ps household ID" required error={errFor("household.fourps_household_id")}>
                  <Input
                    type="text"
                    maxLength={100}
                    className={`code ${invalidCls("household.fourps_household_id")}`}
                    data-field="household.fourps_household_id"
                    aria-invalid={bad("household.fourps_household_id") || undefined}
                    value={household.fourps_household_id}
                    onChange={(e) => handleHouseholdChange("fourps_household_id", e.target.value)}
                    required
                  />
                </FormGroup>
              )}
            </div>
          </section>
        )}

        {step === 2 && (
          <section aria-labelledby="step-title" className="space-y-4">
            <h2 id="step-title" className="text-xl font-bold">Members</h2>
            <p>Add everyone who lives in the household. Exactly one member is the head. Start with the head, then the spouse, then the children.</p>
            {members.map((member, index) => {
              const fk = (name) => `members.${index}.${name}`;
              const age = computeAge(member.birth_date, ageRef);
              const dupIdx = dupWith(index);
              const isCollapsed = Boolean(collapsed[index]);
              const chip = memberChip(member, ageRef);
              const meta = [
                member.relation_to_head === "HEAD" ? "Head of household" : relationLabel(member.relation_to_head),
                age !== null ? `${age} ${age === 1 ? "yr" : "yrs"}` : null,
                member.sex === "F" ? "Female" : "Male",
              ].filter(Boolean).join(", ");

              return (
                <div
                  key={index}
                  id={`member-card-${index}`}
                  className={`member-card ${isCollapsed ? "collapsed" : ""}`}
                  style={{ "--tab": CHIP_VAR[chip.cls] }}
                >
                  <div className="member-head">
                    <button type="button" className="member-id" onClick={() => toggleMember(index)} aria-expanded={!isCollapsed}>
                      <span className="member-no">{index + 1}</span>
                      <span style={{ minWidth: 0 }}>
                        <span className="member-name" style={{ display: "block" }}>{memberName(member, index)}</span>
                        <span className="member-meta">{meta}</span>
                      </span>
                    </button>
                    <div className="member-actions">
                      <span className={`pchip ${chip.cls}`}>{chip.label}</span>
                      {member.relation_to_head !== "HEAD" && (
                        <Button variant="ghost" size="sm" onClick={() => setAsHead(index)} title="Swap this member with the current head" iconLeft={<UserCheck className="h-3.5 w-3.5" />}>
                          Make head
                        </Button>
                      )}
                      {members.length > 1 && (
                        <IconButton variant="ghost-danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setRemoveIdx(index)} title="Remove member" />
                      )}
                      <IconButton
                        icon={<ChevronDown className="h-4 w-4" style={{ transform: isCollapsed ? "rotate(-90deg)" : "none", transition: "transform 0.2s ease" }} />}
                        onClick={() => toggleMember(index)}
                        title={isCollapsed ? "Show details" : "Hide details"}
                      />
                    </div>
                  </div>

                  {dupIdx !== null && (
                    <div className="field-warn" style={{ margin: "0 1.25rem 0.75rem 1.5rem" }}>
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      Same name and birth date as member {dupIdx + 1}. Check that this is not a duplicate.
                    </div>
                  )}

                  {!isCollapsed && (
                    <div className="member-body">
                      <div>
                        <p className="field-block-title">Identity</p>
                        <FormGrid cols={3}>
                          {memberText(index, "last_name", "Last name", { required: true, placeholder: "e.g. Dela Cruz" })}
                          {memberText(index, "first_name", "First name", { required: true, placeholder: "e.g. Juan" })}
                          {memberText(index, "middle_name", "Middle name", { placeholder: "e.g. Santos" })}
                          {memberSelect(index, "relation_to_head", "Relation to head", RELATIONS_TO_HEAD, { required: true })}
                          <FormGroup label="Date of birth" required error={errFor(fk("birth_date"))}>
                            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                              <Input
                                type="date"
                                aria-label="Date of birth"
                                min={MIN_DOB}
                                max={todayStr}
                                className={invalidCls(fk("birth_date"))}
                                data-field={fk("birth_date")}
                                aria-invalid={bad(fk("birth_date")) || undefined}
                                value={member.birth_date}
                                onChange={(e) => handleMemberChange(index, "birth_date", e.target.value)}
                                required
                              />
                              {age !== null && <span className="age-chip">{age} {age === 1 ? "yr" : "yrs"}</span>}
                            </div>
                          </FormGroup>
                          <FormGroup label="Sex" required>
                            <div className="seg-control" data-field={fk("sex")} role="group" aria-label="Sex">
                              <button type="button" className={`seg-btn ${member.sex === "F" ? "on" : ""}`} aria-pressed={member.sex === "F"} onClick={() => handleSexChange(index, "F")}>
                                <Venus size={15} strokeWidth={2.5} />Female
                              </button>
                              <button type="button" className={`seg-btn ${member.sex === "M" ? "on" : ""}`} aria-pressed={member.sex === "M"} onClick={() => handleSexChange(index, "M")}>
                                <Mars size={15} strokeWidth={2.5} />Male
                              </button>
                            </div>
                          </FormGroup>
                          {member.relation_to_head === "OTHER" &&
                            memberText(index, "relation_other", "Specify relation", { required: true, placeholder: "e.g. Grandparent, boarder", className: "span-3" })}
                        </FormGrid>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <button type="button" className="add-member" onClick={addMember}>
              <Plus className="h-4 w-4" /> Add family member
            </button>
          </section>
        )}

        {step === 3 && (
          <section aria-labelledby="step-title" className="space-y-4">
            <h2 id="step-title" className="text-xl font-bold">Member details</h2>
            <p>Background, PhilHealth, and health for one member at a time. Pick a member.</p>
            <div role="group" aria-label="Member" className="flex flex-wrap gap-2" data-member-picker>
              {members.map((m, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={di === i}
                  onClick={() => setDetailIdx(i)}
                  className={`min-h-12 rounded-md border px-4 font-bold ${di === i ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground"}`}
                >
                  {memberName(m, i)}
                </button>
              ))}
            </div>
            {(() => {
              const index = di;
              const member = members[index];
              const fk = (name) => `members.${index}.${name}`;
              return (
                <div className="member-body form-panel" key={index}>
                  <div>
                    <p className="field-block-title">Background and PhilHealth</p>
                    <FormGrid cols={3}>
                      {memberSelect(index, "civil_status_code", "Civil status", CIVIL_STATUSES, { required: true })}
                      {memberSelect(index, "education_code", "Education", EDUCATION_LEVELS, { required: true })}
                      {memberSelect(index, "religion_code", "Religion", RELIGIONS)}
                      {member.religion_code === "OTH" &&
                        memberText(index, "religion_other", "Specify religion", { required: true, className: "span-3" })}
                      {memberText(index, "occupation", "Occupation", { placeholder: "e.g. Farmer, vendor, student" })}
                      {memberText(index, "philhealth_id", "PhilHealth ID", { placeholder: "12 digits", maxLength: 12, inputMode: "numeric", code: true })}
                      {member.philhealth_id ? (
                        memberSelect(index, "philhealth_membership", "PhilHealth membership", PHILHEALTH_MEMBERSHIPS)
                      ) : <div />}
                      {member.philhealth_id && member.philhealth_membership === "MEMBER" &&
                        memberSelect(index, "philhealth_category", "PhilHealth category", PHILHEALTH_CATEGORIES)}
                    </FormGrid>
                  </div>

                  <div>
                    <p className="field-block-title">Health</p>
                    <div className="toggle-grid">
                      {member.sex === "F" && (
                        <label className={`toggle-card t-maternal ${member.is_pregnant ? "on" : ""}`}>
                          <input type="checkbox" checked={member.is_pregnant} onChange={(e) => handleMemberChange(index, "is_pregnant", e.target.checked)} />
                          <span><strong>Pregnant</strong><span>Adds her to the pregnant women masterlist.</span></span>
                        </label>
                      )}
                      {member.sex === "F" && (
                        <label className={`toggle-card ${member.uses_fp ? "on" : ""}`}>
                          <input type="checkbox" checked={member.uses_fp} onChange={(e) => handleMemberChange(index, "uses_fp", e.target.checked)} />
                          <span><strong>Uses family planning</strong><span>Record the method and status.</span></span>
                        </label>
                      )}
                      <label className={`toggle-card t-pwd ${member.is_pwd ? "on" : ""}`}>
                        <input type="checkbox" checked={member.is_pwd} onChange={(e) => handleMemberChange(index, "is_pwd", e.target.checked)} />
                        <span><strong>Person with disability</strong><span>Adds them to the PWD masterlist.</span></span>
                      </label>
                    </div>

                    {(member.is_pregnant || member.uses_fp || member.is_pwd) && (
                      <FormGrid cols={3} className="mt-4">
                        {member.sex === "F" && member.is_pregnant && (
                          <FormGroup label="Last menstrual period" required error={errFor(fk("lmp_date"))}>
                            <Input
                              type="date"
                              max={todayStr}
                              className={invalidCls(fk("lmp_date"))}
                              data-field={fk("lmp_date")}
                              aria-invalid={bad(fk("lmp_date")) || undefined}
                              value={member.lmp_date}
                              onChange={(e) => handleMemberChange(index, "lmp_date", e.target.value)}
                              required
                            />
                          </FormGroup>
                        )}
                        {member.sex === "F" && member.uses_fp &&
                          memberSelect(index, "fp_method_code", "Family planning method", FP_METHODS, { required: true })}
                        {member.sex === "F" && member.uses_fp && member.fp_method_code === "OTH" &&
                          memberText(index, "fp_method_other", "Specify method", { required: true })}
                        {member.sex === "F" && member.uses_fp &&
                          memberSelect(index, "fp_status_code", "Family planning status", FP_STATUSES)}
                        {member.is_pwd &&
                          memberSelect(index, "disability_type_code", "Disability type", DISABILITY_TYPES, { required: true })}
                      </FormGrid>
                    )}

                    <p className="form-label" style={{ marginTop: "1rem" }}>Diagnosed conditions</p>
                    <div className="chip-row" role="group" aria-label="Diagnosed conditions">
                      {MEDICAL_CONDITIONS.map((cond) => {
                        const checked = (member.medical_conditions || []).includes(cond.code);
                        return (
                          <button
                            type="button"
                            key={cond.code}
                            className={`condition-chip ${checked ? "active" : ""}`}
                            aria-pressed={checked}
                            onClick={() => handleConditionToggle(index, cond.code)}
                          >
                            <span className="chip-mark">{checked ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}</span>
                            {cond.label}
                          </button>
                        );
                      })}
                    </div>
                    {(member.medical_conditions || []).includes("OTH") && (
                      <div style={{ marginTop: "0.65rem", maxWidth: "360px" }}>
                        {memberText(index, "other_condition_specify", "Specify condition", { required: true })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </section>
        )}

        {step === 4 && (
          <section aria-labelledby="step-title" className="space-y-4" data-review>
            <h2 id="step-title" className="text-xl font-bold">Review</h2>
            <p>Check each row the way you check the paper form. Go back to any step to fix it.</p>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 form-panel">
              <dt className="font-bold">Household number</dt><dd>Assigned when it syncs</dd>
              <dt className="font-bold">Date of visit</dt><dd className="tabular-nums">{household.date_of_visit || "Not set"}</dd>
              <dt className="font-bold">Zone</dt><dd>{zoneName}</dd>
              <dt className="font-bold">Water source</dt><dd>{reviewHh[24] || "Not stated"}</dd>
              <dt className="font-bold">Toilet facility</dt><dd>{reviewHh[25] || "Not stated"}</dd>
              <dt className="font-bold">4Ps</dt><dd>{reviewHh[14]}</dd>
            </dl>
            {reviewRows.map(({ row, i }) => (
              <article key={i} className="form-panel" data-review-member>
                <h3 className="text-lg font-bold">{row[3]}, {row[4]} {row[5]}</h3>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
                  {REVIEW_FIELDS.map(([idx, label]) => (row[idx] ? (
                    <React.Fragment key={idx}><dt className="font-bold">{label}</dt><dd className="tabular-nums">{row[idx]}</dd></React.Fragment>
                  ) : null))}
                </dl>
              </article>
            ))}
            {failing.length > 0 && (
              <div role="alert" className="rounded-lg border-2 border-destructive p-4" data-review-issues>
                <p className="font-bold">{failing.length} to fix before saving</p>
                <ul className="mt-2 space-y-1">
                  {failing.map((c) => (
                    <li key={c.key}>
                      <button type="button" className="min-h-12 text-left font-bold text-destructive underline underline-offset-2" onClick={() => { setAttempted(true); focusField(c.key); }}>
                        {c.message}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        <div className="action-bar sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 mt-6 flex gap-3 md:justify-end -mx-4 border-t border-border bg-background px-4 py-2 md:bottom-0 md:mx-0 md:px-0 md:py-3" data-action-bar>
          {step === 1 ? (
            <UiButton size="lg" variant="ghost" onClick={() => navigate("/")}>Cancel</UiButton>
          ) : (
            <UiButton size="lg" variant="outline" onClick={() => goStep(step - 1)}>Back</UiButton>
          )}
          {step < 4 ? (
            <UiButton size="lg" type="submit" className="flex-1 md:flex-none">Next: {STEPS[step][1]}</UiButton>
          ) : (
            <UiButton size="lg" type="submit" className="flex-1 md:flex-none" disabled={submitting}>
              {submitting ? "Saving household" : "Save household"}
            </UiButton>
          )}
        </div>
        <p className="mt-2 text-sm">
          Every change is kept on this device. <button type="button" className="link-btn" onClick={discardDraft}>Clear the form</button>
        </p>
      </form>

      <Modal
        isOpen={removeIdx !== null}
        onClose={() => setRemoveIdx(null)}
        title="Remove this member?"
        subtitle={removeIdx !== null ? memberDisplay(removeIdx) : ""}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoveIdx(null)}>Keep member</Button>
            <Button variant="danger" onClick={confirmRemove}>Remove member</Button>
          </>
        }
      >
        <div className="notice notice-danger">
          <AlertTriangle className="h-[18px] w-[18px] shrink-0" />
          <span>Everything entered for <strong>{removeIdx !== null ? memberDisplay(removeIdx) : ""}</strong> will be cleared from this form.</span>
        </div>
        <p className="form-hint">To change who heads the household, use <strong>Make head</strong> instead.</p>
      </Modal>
    </div>
  );
}
