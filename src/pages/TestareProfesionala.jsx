import ManagerAttemptDialog from "../components/testare/ManagerAttemptDialog";
import TestareUserViews from "../components/testare/TestareUserViews";
import PanouGeneral from "../components/testare/PanouGeneral";
import ListaTeste from "../components/testare/ListaTeste";
import Incercari from "../components/testare/Incercari";
import Atribuiri from "../components/testare/Atribuiri";
import Rezultate from "../components/testare/Rezultate";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ClipboardList,
  GraduationCap,
  Plus,
  RefreshCw,
  Trophy,
  X,
  Pencil,
  ArrowRight,
  Eye,
  Archive,
  ArchiveRestore,
  Clock3,
  CheckCircle2,
  FileCheck2,
  Sparkles,
  ShieldCheck,
  LayoutDashboard,
  Search,
  Users,
  BarChart3,
  Settings2,
  CalendarDays,
  Layers3,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  Target,
  Activity,
  ArrowLeft,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/authStore";
import {
  getAssignedTests,
  getMyTestResults,
  getManagedTests,
  getDashboardStats,
  startProfessionalTest,
  archiveProfessionalTest,
  restoreProfessionalTest,
  getManagedTestResults,
  getVersionAssignments,
} from "../services/professionalTestingService";
import { TestingSectionPicker } from "../components/testare/TestingUI";
import "./TestareProfesionala.css";
import "../components/testare/TestingDesign.css";

const rowsOf = (data, key) => {
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.[key]) ? data[key] : [];
};

const messageOf = (error) =>
  error?.response?.data?.message || "Solicitarea nu a reușit. Încearcă din nou.";

// Editorul folosește ID-ul versiunii, nu ID-ul testului.
const versionIdOf = (item) =>
  item?.version_id ??
  item?.latest_version_id ??
  item?.current_version_id ??
  item?.version?.id ??
  item?.latest_version?.id ??
  null;

// Fiecare atribuire rămâne o intrare independentă.
const groupAssigned = (items) => items;
const assignmentIdOf = (item) => item?.assignment_id ?? null;

// Load administrative screens on demand; the exam entry stays in the main chunk.
const ProfessionalDevelopment = lazy(() => import("../components/testare/ProfessionalDevelopment"));
const QuestionBank = lazy(() => import("../components/testare/QuestionBank"));
const SetariTestare = lazy(() => import("../components/testare/SetariTestare"));
function DeferredSection({children}) {
  return <Suspense fallback={<div className="pt-deferred-loading" role="status">Se încarcă secțiunea…</div>}>{children}</Suspense>;
}

function TestareProfesionala() {
  const navigate = useNavigate();
  const location = useLocation();
  const focusRef = useRef(null);
  const query = new URLSearchParams(location.search);
  const requestedAssignment = query.get("atribuire");
  const requestedVersion = query.get("versiune");
  const hasTarget = query.has("atribuire") || query.has("versiune");
  const fromNotification = hasTarget || query.get("tab") === "assigned";
  const { user } = useAuth();
  const canManage = user?.role === "ADMIN" || user?.role === "EDITOR";
  const canDelete = user?.role === "ADMIN";
  const [tab, setTab] = useState(fromNotification || !canManage ? "assigned" : "dashboard");
  const [dashboardSearch, setDashboardSearch] = useState("");
  const [testSearch, setTestSearch] = useState("");
  const [testStatus, setTestStatus] = useState("all");
  const [testView, setTestView] = useState("list");
  const [testPage, setTestPage] = useState(1);
  const [dashboardPage, setDashboardPage] = useState(1);
  const [assignmentRows, setAssignmentRows] = useState([]);
  const [assignmentLoading, setAssignmentLoading] = useState(false);
  const [assignmentError, setAssignmentError] = useState("");
  const [assignmentSearch, setAssignmentSearch] = useState("");
  const [assignmentStatus, setAssignmentStatus] = useState("all");
  const [assignmentPage, setAssignmentPage] = useState(1);
  const [attemptRows, setAttemptRows] = useState([]);
  const [attemptLoading, setAttemptLoading] = useState(false);
  const [attemptError, setAttemptError] = useState("");
  const [attemptSearch, setAttemptSearch] = useState("");
  const [attemptStatus, setAttemptStatus] = useState("all");
  const [attemptPage, setAttemptPage] = useState(1);
  const [settingsSection, setSettingsSection] = useState("general");
  const [reportSearch, setReportSearch] = useState("");
  const [reportTest, setReportTest] = useState("all");
  const [historyTestId, setHistoryTestId] = useState(null);
  const reviewQuery = new URLSearchParams(location.search);
  const reviewId = reviewQuery.get("evaluare");
  const managerAttemptId = canManage && /^[1-9]\d*$/.test(reviewId || "") ? reviewId : null;
  const reviewOrigin = reviewQuery.get("tab") === "reports" ? "reports" : "attempts";
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (["assigned", "results", "development"].includes(params.get("tab")) || (canManage && ["reports", "attempts"].includes(params.get("tab")))) setTab(params.get("tab"));
    else if (managerAttemptId) setTab(reviewOrigin);
  }, [location.search, canManage, managerAttemptId, reviewOrigin]);
  const [reportPage, setReportPage] = useState(1);
  const [assigned, setAssigned] = useState([]);
  const [results, setResults] = useState([]);
  const [managed, setManaged] = useState([]);
  const [archived, setArchived] = useState([]);
  const [archiveView, setArchiveView] = useState("active");
  const historyTests = useMemo(() => [...managed, ...archived].flatMap(test => {
    const ids = Array.isArray(test.history_version_ids) ? test.history_version_ids : [versionIdOf(test)];
    return ids.filter(id => id != null).map(id => ({ ...test, version_id: id }));
  }), [managed, archived]);
  const [dashboardMetrics, setDashboardMetrics] = useState(null);
  const [dashboardMetricsError, setDashboardMetricsError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [startingId, setStartingId] = useState(null);
  const [integrityTarget, setIntegrityTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setDashboardMetricsError("");
      const [a, r, m, ar, statsResponse] = await Promise.all([
        getAssignedTests(),
        getMyTestResults(),
        canManage ? getManagedTests() : Promise.resolve({ tests: [] }),
        canManage ? getManagedTests("archived") : Promise.resolve({ tests: [] }),
        canManage
          ? getDashboardStats().catch((err) => {
              setDashboardMetricsError(messageOf(err));
              return null;
            })
          : Promise.resolve(null),
      ]);
      setAssigned(groupAssigned(rowsOf(a, "tests")));
      setResults(rowsOf(r, "results"));
      setManaged(rowsOf(m, "tests"));
      setArchived(rowsOf(ar, "tests"));
      setDashboardMetrics(statsResponse?.stats ?? null);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    if (fromNotification) setTab("assigned");
    load();
  }, [load, location.key, fromNotification]);

  // Identificăm atribuirea exactă, nu doar titlul testului.
  const matchingAssignments = hasTarget
    ? assigned.filter((item) => {
        if (
          requestedAssignment !== null &&
          (!/^[1-9]\d*$/.test(requestedAssignment) ||
            String(assignmentIdOf(item)) !== requestedAssignment)
        )
          return false;
        if (
          requestedVersion !== null &&
          (!/^[1-9]\d*$/.test(requestedVersion) || String(versionIdOf(item)) !== requestedVersion)
        )
          return false;
        return true;
      })
    : [];
  const targetTest = matchingAssignments.length === 1 ? matchingAssignments[0] : null;
  const showTarget = tab === "assigned" && hasTarget;

  useEffect(() => {
    if (!showTarget || loading || error) return;
    const frame = window.requestAnimationFrame(() => {
      focusRef.current?.scrollIntoView({ block: "start", behavior: "auto" });
      focusRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [showTarget, loading, error, location.key]);

  const clearTestFocus = () => {
    setTab("assigned");
    navigate("/testare?tab=assigned", { replace: true });
  };
  const changeTab = (id) => {
    setHistoryTestId(null);
    if ((id !== "assigned" && fromNotification) || ["reports", "attempts", "results", "development"].includes(new URLSearchParams(location.search).get("tab"))) {
      navigate("/testare", { replace: true });
    }
    setTab(id);
  };

  const openEditor = (item) => {
    const versionId = versionIdOf(item);
    if (versionId == null) {
      toast.error("Nu am primit ID-ul versiunii. Verifică răspunsul API pentru lista testelor.");
      return;
    }
    navigate(`/testare/${encodeURIComponent(versionId)}/editare`);
  };

  const openAssignedTest = (item) => {
    setIntegrityTarget(item);
  };
  const beginAssignedTest = async (item) => {
    const versionId = versionIdOf(item);
    const assignmentId = assignmentIdOf(item);
    if (versionId == null || assignmentId == null || startingId != null) return;
    setStartingId(String(assignmentId));
    try {
      const data = await startProfessionalTest(versionId, assignmentId, {policy:item.integrity_policy, warningLimit:item.tab_warning_limit});
      const attemptId = data?.attempt?.id;
      if (attemptId == null) throw new Error("Serverul nu a returnat ID-ul încercării.");
      navigate(`/testare/incercari/${encodeURIComponent(attemptId)}`);
    } catch (err) {
      toast.error(err?.response?.data?.message || err.message || "Nu s-a putut începe testul.");
      if (err?.response?.data?.code === "INTEGRITY_POLICY_CHANGED") await load();
    } finally {
      setStartingId(null);
    }
  };

  // Accesarea unei încercări deja încheiate nu pornește o testare nouă.
  const openFinishedAttempt = (item) => {
    const attemptId = item?.attempt_id ?? item?.attempt?.id ?? item?.id;

    if (attemptId == null) {
      toast.error("Rezultatul nu conține ID-ul încercării.");
      return;
    }

    navigate(`/testare/incercari/${encodeURIComponent(attemptId)}/rezultat`);
  };

  const finishedForVersion = (assignmentId) => {
    if (assignmentId == null) return [];
    return results.filter(
      (r) =>
        String(r.assignment_id) === String(assignmentId) &&
        ["SUBMITTED", "EXPIRED", "FINISHED", "COMPLETED"].includes(
          String(r.status ?? r.attempt_status ?? "SUBMITTED").toUpperCase(),
        ),
    );
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting || !canDelete) return;
    const testId = deleteTarget.id;
    setDeleting(true);
    try {
      const restoring = Boolean(deleteTarget.archived_at);
      if (restoring) await restoreProfessionalTest(testId);
      else await archiveProfessionalTest(testId);
      setDeleteTarget(null);
      toast.success(restoring ? "Test restaurat." : "Test arhivat. Istoricul a fost păstrat.");
      await load();
    } catch (err) {
      toast.error(messageOf(err));
    } finally {
      setDeleting(false);
    }
  };

  const loadAttempts = useCallback(async () => {
    if (!canManage) return;
    const versions = [...new Set(historyTests.map(versionIdOf).filter((id) => id != null))];
    setAttemptLoading(true);
    setAttemptError("");
    try {
      const outcomes = await Promise.allSettled(versions.map((id) => getManagedTestResults(id)));
      const rows = [];
      let failures = 0;
      outcomes.forEach((outcome, index) => {
        if (outcome.status !== "fulfilled") {
          failures += 1;
          return;
        }
        const version = versions[index];
        const test = historyTests.find((item) => String(versionIdOf(item)) === String(version));
        rowsOf(outcome.value, "results").forEach((attempt) =>
          rows.push({
            ...attempt,
            version_id: version,
            test_title: test?.title ?? test?.test_title ?? "Test profesional",
          }),
        );
      });
      rows.sort((a, b) => new Date(b.started_at || 0) - new Date(a.started_at || 0));
      setAttemptRows(rows);
      if (failures)
        setAttemptError(
          `Nu au putut fi încărcate rezultatele pentru ${failures} versiuni. Datele afișate pot fi incomplete.`,
        );
    } catch (err) {
      setAttemptError(messageOf(err));
    } finally {
      setAttemptLoading(false);
    }
  }, [canManage, historyTests]);

  useEffect(() => {
    if ((tab === "attempts" || tab === "reports") && canManage && !loading) loadAttempts();
  }, [tab, canManage, loading, loadAttempts]);

  const loadAssignments = useCallback(async () => {
    if (!canManage) return;
    const versions = [...new Set(historyTests.map(versionIdOf).filter((id) => id != null))];
    setAssignmentLoading(true);
    setAssignmentError("");
    try {
      const responses = await Promise.allSettled(versions.map((id) => getVersionAssignments(id)));
      const all = [];
      let failures = 0;
      responses.forEach((response, index) => {
        if (response.status !== "fulfilled") {
          failures += 1;
          return;
        }
        const versionId = versions[index];
        const test = historyTests.find((item) => String(versionIdOf(item)) === String(versionId));
        rowsOf(response.value, "assignments").forEach((assignment) =>
          all.push({
            ...assignment,
            version_id: versionId,
            test_title: test?.title ?? test?.test_title ?? "Test profesional",
          }),
        );
      });
      all.sort((a, b) => new Date(b.assigned_at || 0) - new Date(a.assigned_at || 0));
      setAssignmentRows(all);
      if (failures)
        setAssignmentError(
          `Nu s-au încărcat atribuirile pentru ${failures} versiuni. Datele afișate pot fi incomplete.`,
        );
    } catch (err) {
      setAssignmentError(messageOf(err));
    } finally {
      setAssignmentLoading(false);
    }
  }, [canManage, historyTests]);

  useEffect(() => {
    if (tab === "assignments" && canManage && !loading) loadAssignments();
  }, [tab, canManage, loading, loadAssignments]);

  // Testele proprii sunt disponibile tuturor rolurilor, inclusiv ADMIN și EDITOR.
  const tabs = [
    ...(canManage ? [{ id: "dashboard", label: "Panou general", icon: LayoutDashboard }] : []),
    { id: "assigned", label: "Testele mele", icon: ClipboardList },
    { id: "results", label: "Rezultatele mele", icon: Trophy },
    { id: "development", label: "Dezvoltare profesională", icon: GraduationCap },
    ...(canManage
      ? [
          { id: "manage", label: "Teste", icon: GraduationCap },
          { id: "attempts", label: "Încercări", icon: Activity },
          { id: "assignments", label: "Atribuiri", icon: Users },
          { id: "reports", label: "Rezultate", icon: Trophy },
          { id: "bank", label: "Bancă de întrebări", icon: Layers3 },
          { id: "settings", label: "Setări", icon: Settings2 },
        ]
      : []),
  ];
  const filteredAssignments = assignmentRows.filter((item) => {
    const query = assignmentSearch.trim().toLocaleLowerCase("ro");
    const status = String(item.progress_status ?? "NOT_STARTED").toUpperCase();
    return (
      `${item.full_name ?? ""} ${item.username ?? ""} ${item.test_title ?? ""}`
        .toLocaleLowerCase("ro")
        .includes(query) &&
      (assignmentStatus === "all" || status === assignmentStatus)
    );
  });
  const assignmentPages = Math.max(1, Math.ceil(filteredAssignments.length / 8));
  const safeAssignmentPage = Math.min(assignmentPage, assignmentPages);
  const visibleAssignments = filteredAssignments.slice(
    (safeAssignmentPage - 1) * 8,
    safeAssignmentPage * 8,
  );
  const assignmentFinished = assignmentRows.filter(
    (item) => item.progress_status === "FINISHED",
  ).length;
  const assignmentStarted = assignmentRows.filter(
    (item) => item.progress_status === "IN_PROGRESS",
  ).length;
  const assignmentPending = assignmentRows.filter(
    (item) => item.progress_status === "NOT_STARTED",
  ).length;
  const current = tab === "assigned" ? assigned : tab === "results" ? results : managed;
  const filteredAttempts = attemptRows.filter((item) => {
    const query = attemptSearch.toLocaleLowerCase("ro");
    const status = String(item.status ?? "").toUpperCase();
    return (
      `${item.user_name_snapshot ?? ""} ${item.test_title ?? ""}`
        .toLocaleLowerCase("ro")
        .includes(query) &&
      (attemptStatus === "all" ||
        (attemptStatus === "finished"
          ? ["SUBMITTED", "EXPIRED", "FINISHED", "COMPLETED"].includes(status)
          : ["STARTED", "IN_PROGRESS", "ACTIVE"].includes(status)))
    );
  });
  const attemptPages = Math.max(1, Math.ceil(filteredAttempts.length / 8));
  const safeAttemptPage = Math.min(attemptPage, attemptPages);
  const visibleAttempts = filteredAttempts.slice((safeAttemptPage - 1) * 8, safeAttemptPage * 8);
  const finishedAttempts = attemptRows.filter((item) =>
    ["SUBMITTED", "EXPIRED", "FINISHED", "COMPLETED"].includes(
      String(item.status ?? "").toUpperCase(),
    ),
  );
  const gradedAttempts = finishedAttempts.filter((item) => typeof item.passed === "boolean");
  const attemptPassRate = gradedAttempts.length
    ? Math.round(
        (100 * gradedAttempts.filter((item) => item.passed).length) / gradedAttempts.length,
      )
    : null;
  const reportRows = finishedAttempts.filter((item) => {
    const q = reportSearch.trim().toLocaleLowerCase("ro");
    return (
      `${item.user_name_snapshot ?? ""} ${item.test_title ?? ""}`
        .toLocaleLowerCase("ro")
        .includes(q) &&
      (reportTest === "all" || String(item.version_id) === reportTest) &&
      (!historyTestId || historyTests.some(t => String(t.id) === historyTestId && String(t.version_id) === String(item.version_id)))
    );
  });
  const reportPages = Math.max(1, Math.ceil(reportRows.length / 8));
  const safeReportPage = Math.min(reportPage, reportPages);
  const visibleReports = reportRows.slice((safeReportPage - 1) * 8, safeReportPage * 8);
  const reportPercentages = finishedAttempts
    .filter(item => (item.percentage ?? item.score_percent) != null)
    .map((item) => Number(item.percentage ?? item.score_percent))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100);
  const reportAverage = reportPercentages.length
    ? Math.round(reportPercentages.reduce((a, b) => a + b, 0) / reportPercentages.length)
    : null;
  const reportGrades = finishedAttempts
    .filter(item => item.grade != null)
    .map((item) => Number(item.grade))
    .filter((n) => Number.isFinite(n));
  const reportGradeAverage = reportGrades.length
    ? (reportGrades.reduce((a, b) => a + b, 0) / reportGrades.length).toFixed(2)
    : null;
  const reportDistribution = [0, 0, 0, 0, 0];
  for (const value of reportPercentages)
    reportDistribution[Math.min(4, Math.floor(value / 20))] += 1;
  const reportKnownPasses = finishedAttempts.filter(
    (item) => typeof item.passed === "boolean" || typeof item.is_passed === "boolean",
  );
  const reportPassRate = reportKnownPasses.length
    ? Math.round(
        (100 *
          reportKnownPasses.filter((item) => item.passed === true || item.is_passed === true)
            .length) /
          reportKnownPasses.length,
      )
    : null;
  const attemptDate = (value) => {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("ro-RO");
  };
  const filteredDashboardTests = managed.filter((item) =>
    `${item.title ?? item.test_title ?? ""} ${item.description ?? ""} ${item.category_name ?? item.category ?? "General"}`
      .toLocaleLowerCase("ro")
      .includes(dashboardSearch.trim().toLocaleLowerCase("ro")),
  );
  const dashboardPages = Math.max(1, Math.ceil(filteredDashboardTests.length / 4));
  const visibleDashboardTests = filteredDashboardTests.slice(
    (Math.min(dashboardPage, dashboardPages) - 1) * 4,
    Math.min(dashboardPage, dashboardPages) * 4,
  );
  const completedResults = results.filter((r) =>
    ["SUBMITTED", "EXPIRED", "FINISHED", "COMPLETED"].includes(
      String(r.status ?? r.attempt_status ?? "SUBMITTED").toUpperCase(),
    ),
  );
  const passedResults = completedResults.filter(
    (r) =>
      r.passed === true ||
      r.is_passed === true ||
      String(r.result ?? "").toUpperCase() === "PASSED",
  );
  const evaluatedResults=completedResults.filter(r=>typeof r.passed==="boolean"||typeof r.is_passed==="boolean"||["PASSED","FAILED"].includes(String(r.result??"").toUpperCase()));
  const knownPasses = evaluatedResults.length > 0;
  const passRate=evaluatedResults.length?Math.round(passedResults.length/evaluatedResults.length*100):null;
  const filteredTests = managed.filter((item) => {
    const searchable =
      `${item.title ?? item.test_title ?? ""} ${item.description ?? ""}`.toLocaleLowerCase("ro");
    const status = String(item.version_status ?? item.status ?? "").toUpperCase();
    return (
      searchable.includes(testSearch.toLocaleLowerCase("ro")) &&
      (testStatus === "all" ||
        (testStatus === "published" ? status === "PUBLISHED" : status === "DRAFT"))
    );
  });
  const testPages = Math.max(1, Math.ceil(filteredTests.length / 5));
  const safeTestPage = Math.min(testPage, testPages);
  const visibleTests = filteredTests.slice((safeTestPage - 1) * 5, safeTestPage * 5);
  const publishedTests = managed.filter(
    (t) => String(t.version_status ?? t.status ?? "").toUpperCase() === "PUBLISHED",
  ).length;
  const draftTests = managed.filter(
    (t) => String(t.version_status ?? t.status ?? "").toUpperCase() === "DRAFT",
  ).length;
  const dashboardStats = [
    { label: "Teste totale", value: managed.length, icon: Layers3, color: "blue" },
    {
      label: "Teste publicate",
      value: managed.filter(
        (t) => String(t.status ?? t.version_status ?? "").toUpperCase() === "PUBLISHED",
      ).length,
      icon: Users,
      color: "violet",
    },
    { label: "Teste atribuite mie", value: assigned.length, icon: ListChecks, color: "cyan" },
    { label: "Rezultatele mele", value: results.length, icon: Trophy, color: "purple" },
  ];

  const sectionCtx = {
    navigate,
    changeTab,
    user,
    canManage,
    canDelete,
    tab,
    setTab,
    dashboardSearch,
    setDashboardSearch,
    testSearch,
    setTestSearch,
    testStatus,
    setTestStatus,
    testView,
    setTestView,
    testPage,
    setTestPage,
    dashboardPage,
    setDashboardPage,
    assignmentRows,
    setAssignmentRows,
    assignmentLoading,
    setAssignmentLoading,
    assignmentError,
    setAssignmentError,
    assignmentSearch,
    setAssignmentSearch,
    assignmentStatus,
    setAssignmentStatus,
    assignmentPage,
    setAssignmentPage,
    attemptRows,
    setAttemptRows,
    attemptLoading,
    setAttemptLoading,
    attemptError,
    setAttemptError,
    attemptSearch,
    setAttemptSearch,
    attemptStatus,
    setAttemptStatus,
    attemptPage,
    setAttemptPage,
    settingsSection,
    setSettingsSection,
    reportSearch,
    setReportSearch,
    reportTest,
    setReportTest,
    reportPage,
    setReportPage,
    assigned,
    setAssigned,
    results,
    setResults,
    managed,
    archived,
    archiveView,
    setArchiveView,
    openHistory: (item) => {
      setReportSearch("");
      setReportTest("all");
      setReportPage(1);
      changeTab("reports");
      setHistoryTestId(String(item.id));
    },
    setManaged,
    loading,
    setLoading,
    error,
    setError,
    // Refolosește editorul existent, în modul de creare (fără modal).
    setShowCreate: () => navigate("/testare/nou/editare"),
    startingId,
    setStartingId,
    deleteTarget,
    setDeleteTarget,
    deleting,
    setDeleting,
    load,
    openEditor,
    openAssignedTest,
    openFinishedAttempt: (item)=>{const id=item?.attempt_id??item?.attempt?.id??item?.id;if(canManage&&/^[1-9]\d*$/.test(String(id))) { const params=new URLSearchParams(); params.set("tab",tab==="reports"?"reports":"attempts"); params.set("evaluare",String(id)); navigate(`/testare?${params}`); }},
    finishedForVersion,
    confirmDelete,
    loadAttempts,
    loadAssignments,
    tabs,
    filteredAssignments,
    assignmentPages,
    safeAssignmentPage,
    visibleAssignments,
    assignmentFinished,
    assignmentStarted,
    assignmentPending,
    current,
    filteredAttempts,
    attemptPages,
    safeAttemptPage,
    visibleAttempts,
    finishedAttempts,
    gradedAttempts,
    attemptPassRate,
    reportRows,
    reportPages,
    safeReportPage,
    visibleReports,
    reportPercentages,
    reportAverage,
    reportGrades,
    reportGradeAverage,
    reportDistribution,
    reportKnownPasses,
    reportPassRate,
    attemptDate,
    filteredDashboardTests,
    dashboardPages,
    visibleDashboardTests,
    completedResults,
    passedResults,
    knownPasses,
    passRate,
    filteredTests,
    testPages,
    safeTestPage,
    visibleTests,
    publishedTests,
    draftTests,
    dashboardStats,
    dashboardMetrics,
    dashboardMetricsError,
    rowsOf,
    messageOf,
    versionIdOf,
    groupAssigned,
  };

  if (managerAttemptId) return <section className="pt-page pt-unified"><ManagerAttemptDialog key={managerAttemptId} attemptId={managerAttemptId} onClose={()=>{setTab(reviewOrigin);const params=new URLSearchParams(location.search);params.delete("evaluare");params.set("tab",reviewOrigin);navigate({pathname:location.pathname,search:`?${params.toString()}`},{replace:true});}} onGraded={async()=>{await load();await loadAttempts();}} origin={reviewOrigin}/></section>;
  return (
    <section className={`pt-page pt-unified ${tab === "dashboard" ? "pt-page-dashboard-v2" : ""}`}>
      <div className="pt-heading">
        <div className="pt-heading-copy">
          <span className="pt-eyebrow">
            <Sparkles size={14} /> BORDER / TESTARE PROFESIONALĂ
          </span>
          <div className="pt-heading-title">
            <div>
              <h1>{tabs.find(t => t.id === tab)?.label || "Testare profesională"}</h1>
              <p>{({dashboard: "Administrarea testării profesionale", assigned: "Consultă testele atribuite și termenele de susținere.", results: "Consultă istoricul evaluărilor și performanța ta.", development: "Instruire, evaluare și progres bazat pe date reale."})[tab] || "Administrarea și configurarea testării profesionale."}</p>
            </div>
          </div>
        </div>
        <div className="pt-actions">
          <button
            className="pt-button pt-button-light"
            type="button"
            onClick={load}
            aria-label="Actualizează"
            disabled={loading}
          >
            <RefreshCw size={17} /> <span>Actualizează</span>
          </button>
          {["dashboard", "manage"].includes(tab) && canManage && <button type="button" className="pt-button pt-button-primary bpg-create" onClick={()=>navigate("/testare/nou/editare")}><Plus size={19}/> Creează test</button>}
        </div>
      </div>

      <div className="pt-panel">
        <nav className="bpg-nav" aria-label="Secțiuni testare profesională">
          <div className="bpg-nav-main">
            {tabs.filter(t=>["dashboard","assigned","results","development"].includes(t.id)).map(({id,label,icon:Icon})=><button key={id} type="button" aria-current={tab===id?"page":undefined} onClick={()=>changeTab(id)}><Icon size={17}/>{label}</button>)}
          </div>
          <TestingSectionPicker mobile label="Secțiune personală" items={tabs.filter(t=>["dashboard","assigned","results","development"].includes(t.id))} value={tab} onChange={changeTab}/>
          {canManage && <TestingSectionPicker label="Administrare" items={tabs.filter(t=>["manage","attempts","assignments","reports","bank","settings"].includes(t.id))} value={tab} onChange={changeTab}/>}
        </nav>
        {error && (
          <div className="pt-error" role="alert">
            {error}
          </div>
        )}
        {tab === "development" ? (
          <DeferredSection><ProfessionalDevelopment canManage={canManage} isAdmin={user?.role === "ADMIN"}/></DeferredSection>
        ) : tab === "bank" && canManage ? (
          <DeferredSection><QuestionBank /></DeferredSection>
        ) : tab === "settings" && canManage ? (
          <DeferredSection><SetariTestare ctx={sectionCtx} /></DeferredSection>
        ) : tab === "reports" && canManage && !loading && !error ? (
          <>
            {historyTestId && <div className="pt-item-actions"><button type="button" className="pt-button pt-button-light" onClick={() => setHistoryTestId(null)}>Afișează toate rezultatele</button></div>}
            <Rezultate ctx={{...sectionCtx, managed: historyTests}} />
          </>
        ) : tab === "assignments" && canManage && !loading && !error ? (
          <Atribuiri ctx={sectionCtx} />
        ) : (tab === "attempts" || tab === "reports") && canManage && !loading && !error ? (
          <Incercari ctx={sectionCtx} />
        ) : tab === "manage" && canManage && !loading && !error ? (
          <ListaTeste ctx={sectionCtx} />
        ) : tab === "dashboard" && !loading && !error ? (
          <PanouGeneral ctx={sectionCtx} />
        ) : (tab === "assigned" || tab === "results") && !loading && !error ? (
          showTarget ? (
            <section
              ref={focusRef}
              tabIndex={-1}
              aria-label="Testul din notificare"
              style={{
                minWidth: 0,
                maxWidth: "100%",
                scrollMarginTop: 110,
                border: "2px solid #2563eb",
                borderRadius: 16,
                padding: "clamp(10px, 2vw, 18px)",
                background: "#f0f6ff",
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  marginBottom: 12,
                }}
              >
                <strong style={{ color: "#1158a7", overflowWrap: "anywhere" }}>
                  {targetTest ? "Testul din notificare" : "Testul solicitat"}
                </strong>
                <button
                  type="button"
                  className="pt-button pt-button-light"
                  onClick={clearTestFocus}
                >
                  <ArrowLeft size={16} /> Toate testele mele
                </button>
              </div>
              {targetTest ? (
                <TestareUserViews
                  key={`${location.key}-${assignmentIdOf(targetTest)}`}
                  mode="assigned"
                  assigned={[targetTest]}
                  results={results}
                  startingId={startingId}
                  onStart={openAssignedTest}
                  onOpenResult={openFinishedAttempt}
                  versionIdOf={assignmentIdOf}
                  finishedForVersion={finishedForVersion}
                />
              ) : (
                <p role="status" style={{ color: "#405b78", overflowWrap: "anywhere" }}>
                  {matchingAssignments.length > 1
                    ? "Există mai multe atribuiri ale acestei versiuni. Accesează toate testele mele pentru a o alege pe cea dorită."
                    : "Testul nu mai este disponibil în lista ta. Este posibil să fi fost șters, retras, să fi expirat sau să nu fie încă disponibil."}
                </p>
              )}
            </section>
          ) : (
            <TestareUserViews
              mode={tab}
              assigned={assigned}
              results={results}
              startingId={startingId}
              onStart={openAssignedTest}
              onOpenResult={openFinishedAttempt}
              versionIdOf={assignmentIdOf}
              finishedForVersion={finishedForVersion}
            />
          )
        ) : loading ? (
          <div className="pt-loading">
            <span className="pt-spinner" aria-hidden="true" /> Se încarcă datele...
          </div>
        ) : !current.length ? (
          <div className="pt-empty">
            <ClipboardList size={36} />
            <h2>
              {tab === "assigned"
                ? "Nu ai teste atribuite"
                : tab === "results"
                  ? "Nu există rezultate"
                  : "Nu există teste create"}
            </h2>
            <p>
              {tab === "manage"
                ? "Creează primul test folosind butonul de mai sus."
                : "Informațiile vor apărea aici când sunt disponibile."}
            </p>
          </div>
        ) : (
          <div className="pt-list">
            {current.map((item, index) => {
              const versionId = versionIdOf(item);
              const completedAttempts =
                tab === "assigned" ? finishedForVersion(assignmentIdOf(item)) : [];
              const latestCompleted = completedAttempts[0];
              const maxAttempts = Number(item.max_attempts ?? item.allowed_attempts);
              const exhausted =
                Number.isFinite(maxAttempts) &&
                maxAttempts > 0 &&
                completedAttempts.length >= maxAttempts;
              return (
                <article
                  className={`pt-item pt-item-${tab}`}
                  key={`${tab}-${item.id ?? item.attempt_id ?? index}`}
                >
                  <div className="pt-item-icon">
                    <ClipboardList size={20} />
                  </div>
                  <div className="pt-item-content">
                    <h2>
                      {item.title ??
                        item.test_title ??
                        item.name ??
                        `Înregistrare #${item.id ?? index + 1}`}
                    </h2>
                    {item.description && <p>{item.description}</p>}
                    <div className="pt-meta">
                      {item.status && (
                        <span
                          className={`pt-status pt-status-${String(item.status).toLowerCase()}`}
                        >
                          {item.status === "PUBLISHED"
                            ? "Publicat"
                            : item.status === "DRAFT"
                              ? "Ciornă"
                              : item.status}
                        </span>
                      )}
                      {item.version_number != null && (
                        <span>
                          <FileCheck2 size={13} /> Versiunea {item.version_number}
                        </span>
                      )}
                      {item.score_percent != null && <span>Rezultat: {item.score_percent}%</span>}
                      {item.grade != null && <span>Nota: {item.grade}</span>}
                      {tab === "assigned" && item._assignmentCount > 1 && (
                        <span>Atribuit de {item._assignmentCount} ori</span>
                      )}
                      {item.duration_minutes != null && (
                        <span>
                          <Clock3 size={13} /> {item.duration_minutes} min
                        </span>
                      )}
                    </div>
                    {tab === "assigned" && (
                      <div className="pt-item-actions">
                        {latestCompleted && (
                          <button
                            className="pt-button pt-button-light"
                            type="button"
                            onClick={() => openFinishedAttempt(latestCompleted)}
                          >
                            <Eye size={17} /> Vezi rezultatul
                          </button>
                        )}
                        {!exhausted && (
                          <button
                            className="pt-button pt-button-primary"
                            type="button"
                            disabled={versionId == null || startingId != null}
                            onClick={() => openAssignedTest(item)}
                          >
                            <ArrowRight size={17} />{" "}
                            {startingId === String(assignmentIdOf(item))
                              ? "Se deschide..."
                              : "Începe testul"}
                          </button>
                        )}
                        {exhausted && (
                          <span className="pt-state">
                            Încercările disponibile au fost utilizate.
                          </span>
                        )}
                      </div>
                    )}
                    {tab === "results" && (
                      <div className="pt-item-actions">
                        <button
                          className="pt-button pt-button-light"
                          type="button"
                          onClick={() => openFinishedAttempt(item)}
                          disabled={(item.attempt_id ?? item.attempt?.id ?? item.id) == null}
                        >
                          <Eye size={17} /> Vezi rezultatul <ArrowRight size={16} />
                        </button>
                      </div>
                    )}
                    {tab === "manage" && canManage && (
                      <div className="pt-item-actions">
                        <button
                          className="pt-button pt-button-light"
                          type="button"
                          onClick={() => openEditor(item)}
                          disabled={versionId == null}
                          title={
                            versionId == null
                              ? "ID-ul versiunii lipsește din răspunsul API"
                              : undefined
                          }
                        >
                          <Pencil size={17} /> Deschide editorul <ArrowRight size={16} />
                        </button>
                        {canDelete && item.id != null && (
                          <button
                            className="pt-button pt-button-danger"
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                id: item.id,
                                title: item.title || `Test #${item.id}`,
                              })
                            }
                            disabled={deleting}
                          >
                            <Archive size={17} /> Arhivează testul
                          </button>
                        )}
                        {versionId == null && (
                          <p style={{ marginTop: 8, fontSize: 12, color: "#a34c20" }}>
                            Versiunea nu poate fi identificată din datele primite.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {integrityTarget && (
        <div className="pt-modal-backdrop">
          <div className="pt-modal pt-exam-intro" role="dialog" aria-modal="true" aria-labelledby="pt-integrity-title" aria-describedby="pt-intro-description">
            <header className="pt-intro-header">
              <span className="pt-intro-emblem"><ShieldCheck size={25} /></span>
              <div><h2 id="pt-integrity-title">Înainte de a începe testul</h2>
                <p id="pt-intro-description">Citește regulile și modul de rezolvare a întrebărilor.</p></div>
              <button type="button" className="pt-icon-button" aria-label="Închide" onClick={() => setIntegrityTarget(null)}><X size={20}/></button>
            </header>
            <div className="pt-intro-body">
              <div className="pt-intro-test"><strong>{integrityTarget.title ?? integrityTarget.test_title ?? "Test profesional"}</strong>
                {integrityTarget.duration_minutes != null && <span><Clock3 size={16}/> {integrityTarget.duration_minutes} minute</span>}
              </div>
              <section className="pt-intro-rules" data-policy={integrityTarget.integrity_policy}>
                <h3><ShieldCheck size={19}/> Reguli de integritate</h3>
                {integrityTarget.integrity_policy === "OFF" ? (
                  <div className="pt-intro-policy"><strong>Ieșirea din pagină este permisă</strong><p>Poți schimba fila sau părăsi pagina și reveni la încercarea activă, cât timp mai ai timp disponibil. Nu se aplică avertismente sau finalizare automată pentru părăsirea paginii.</p></div>
                ) : integrityTarget.integrity_policy === "MONITOR_ONLY" ? (
                  <div className="pt-intro-policy"><strong>Monitorizare fără sancțiune automată</strong><p>Schimbarea filei sau părăsirea paginii poate fi înregistrată. Poți reveni la încercarea activă; aceste incidente nu finalizează automat testul.</p></div>
                ) : integrityTarget.integrity_policy === "WARNING" ? (
                  <div className="pt-intro-policy"><strong>Limită de avertismente: {integrityTarget.tab_warning_limit}</strong><p>Fiecare episod eligibil de părăsire a paginii, înregistrat de sistem, poate genera un avertisment. Poți continua după revenire până la limita configurată.</p><div className="pt-intro-threshold"><span><b>{integrityTarget.tab_warning_limit}</b> avertismente permise</span><span><b>{Number(integrityTarget.tab_warning_limit) + 1}</b> incidentul la care se finalizează testul</span></div><p>La depășirea limitei, încercarea se finalizează automat pe baza răspunsurilor salvate. Încercarea finalizată nu poate fi reluată.</p></div>
                ) : integrityTarget.integrity_policy === "AUTO_FINISH" ? (
                  <div className="pt-intro-policy"><strong>Finalizare automată de la primul incident</strong><p>Nu sunt permise părăsiri ale paginii. La primul incident eligibil, testul se finalizează automat pe baza răspunsurilor salvate. Reîncărcarea sau redeschiderea paginii de test poate, de asemenea, determina finalizarea. Încercarea finalizată nu poate fi reluată.</p></div>
                ) : <p>Politica de integritate va fi verificată la pornirea testului.</p>}
                <div className="pt-intro-rule-details">
                  <div><strong>Ce înseamnă părăsirea paginii?</strong><p>Schimbarea filei, minimizarea browserului, trecerea în altă aplicație pe telefon, navigarea către altă pagină sau închiderea filei pot fi detectate drept incidente, în funcție de browser și de politica activă.</p></div>
                  <div><strong>Întreruperea conexiunii sau a dispozitivului</strong><p>Pierderea internetului nu este, singură, un incident de părăsire. La revenire, sistemul verifică starea încercării; răspunsurile nesalvate pot fi pierdute. Cronometrul nu se oprește.</p></div>
                  <div><strong>Inactivitate și expirarea timpului</strong><p>Dacă testul are activată finalizarea pentru inactivitate, acesta se poate încheia automat conform setării respective. La expirarea timpului, încercarea se încheie indiferent de politica de integritate.</p></div>
                  <div><strong>După finalizare</strong><p>O nouă încercare este posibilă numai dacă regulile de reîncercare și atribuirea o permit. Incidentele înregistrate nu constituie, în sine, dovada unei fraude.</p></div>
                </div>
              </section>
              <section aria-labelledby="pt-intro-types">
                <h3 className="pt-intro-section-title" id="pt-intro-types"><ListChecks size={19}/> Cum răspunzi la întrebări</h3>
                <p className="pt-intro-muted">În funcție de test, poți întâlni unul sau mai multe dintre tipurile următoare.</p>
                <div className="pt-intro-types">
                  {[
                    ["Un singur răspuns corect", "Selectează o singură variantă, inclusiv dacă variantele sunt imagini."],
                    ["Mai multe răspunsuri corecte", "Bifează toate variantele pe care le consideri corecte."],
                    ["Adevărat sau fals", "Alege dacă afirmația prezentată este corectă sau greșită."],
                    ["Hotspot — selectare zonă", "Apasă pe zona solicitată din imagine."],
                    ["Asociere elemente", "Potrivește fiecare element cu textul sau imaginea corespunzătoare."],
                    ["Răspuns scurt", "Scrie cuvântul, numărul sau expresia cerută și apasă Salvează răspunsul."],
                    ["Răspuns liber", "Formulează răspunsul în cuvintele tale și salvează-l. Acesta va fi evaluat manual."],
                    ["Studiu de caz", "Citește situația practică și selectează răspunsurile la cerințele prezentate."]
                  ].map(([title, description], index) => <div className="pt-intro-type" key={title}><span className="pt-intro-number">{index+1}</span><div><strong>{title}</strong><p>{description}</p></div></div>)}
                </div>
              </section>
              <div className="pt-intro-note"><Clock3 size={19}/><p>Citește cu atenție fiecare cerință. Verifică răspunsurile înainte de finalizare, dacă regulile de navigare permit revenirea.</p></div>
            </div>
            <footer className="pt-modal-actions pt-intro-footer">
              <button type="button" autoFocus className="pt-button pt-button-light" onClick={() => setIntegrityTarget(null)}>Anulează</button>
              <button type="button" className="pt-button pt-button-primary" disabled={startingId != null} onClick={() => {
                const item = integrityTarget;
                setIntegrityTarget(null);
                void beginAssignedTest(item);
              }}>Am înțeles – Începe testul <ArrowRight size={17}/></button>
            </footer>
          </div>
        </div>
      )}
      {deleteTarget && canDelete && (
        <div className="pt-modal-backdrop" onClick={() => !deleting && setDeleteTarget(null)}>
          <div
            className="pt-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="pt-delete-title"
            aria-describedby="pt-delete-description"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pt-modal-header">
              <h2 id="pt-delete-title">{deleteTarget.archived_at ? "Restaurarea testului" : "Arhivarea testului"}</h2>
              <button
                type="button"
                className="pt-icon-button"
                aria-label="Închide"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                <X size={20} />
              </button>
            </div>
            <p id="pt-delete-description" className="pt-delete-warning">
              <strong>{deleteTarget.title}</strong> — {deleteTarget.archived_at
                ? "Testul va reveni în lista activă. Atribuirile vechi pot redeveni disponibile dacă regulile și termenele permit."
                : "Testul nu va mai putea fi atribuit sau început. Toate versiunile, atribuirile și rezultatele vor fi păstrate."}
            </p>
            <div className="pt-modal-actions">
              <button
                type="button"
                className="pt-button pt-button-light"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                Anulează
              </button>
              <button
                type="button"
                className="pt-button pt-button-danger"
                disabled={deleting}
                onClick={confirmDelete}
              >
                {deleteTarget.archived_at ? <ArchiveRestore size={17} /> : <Archive size={17} />} {deleting ? "Se procesează..." : deleteTarget.archived_at ? "Restaurează" : "Arhivează"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default TestareProfesionala;
