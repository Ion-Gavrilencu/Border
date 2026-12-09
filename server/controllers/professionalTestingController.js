const pool = require("../config/database");
const development = require("./professionalDevelopmentEngine");
const { notifyTestAssignment } = require("../services/professionalTestNotificationService");
const INTEGRITY_POLICIES = new Set(["OFF", "MONITOR_ONLY", "WARNING", "AUTO_FINISH"]);
const validIntegrity = (p) => p === null || INTEGRITY_POLICIES.has(p);
async function globalIntegrity(client) {
  const r = await client.query("SELECT policy,warning_limit FROM professional_test_integrity_settings WHERE id=1");
  return r.rows[0] || {policy:"OFF",warning_limit:3};
}
async function effectiveIntegrity(client, version) {
  if (version.integrity_policy !== null) return {policy:version.integrity_policy,warning_limit:version.tab_warning_limit};
  return globalIntegrity(client);
}
const attemptPolicy = (a) => a.applied_integrity_policy;
const EVENT_KINDS = new Set(["PAGE_HIDDEN", "PAGE_LEFT", "PAGE_REOPENED"]);
// Apelată numai după blocarea rândului încercării în aceeași tranzacție.
async function recordIntegrityEvent(client, attempt, eventId, kind) {
  const policy = attemptPolicy(attempt);
  const inserted = await client.query(
    `INSERT INTO professional_test_integrity_events(attempt_id,event_id,event_kind,applied_policy)
     VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
    [attempt.id,eventId,kind,policy],
  );
  const count = (await client.query("SELECT COUNT(*)::int AS count FROM professional_test_integrity_events WHERE attempt_id=$1",[attempt.id])).rows[0].count;
  const finish = policy === "AUTO_FINISH" || (policy === "WARNING" && count > attempt.applied_warning_limit);
  if (inserted.rowCount) await client.query(
    `UPDATE professional_test_integrity_events SET event_number=$3,action_taken=$4 WHERE attempt_id=$1 AND event_id=$2`,
    [attempt.id,eventId,count,finish ? "FINALIZED" : policy === "WARNING" ? "WARNED" : "RECORDED"],
  );
  return {count,finish};
}
async function integrityEvents(client,id) {
  const r=await client.query(`SELECT created_at,event_kind,applied_policy,event_number,action_taken FROM professional_test_integrity_events WHERE attempt_id=$1 ORDER BY created_at DESC,event_id DESC LIMIT 100`,[id]);
  return r.rows;
}
const interactive = require("./interactiveQuestionEngine");
const VALID_TYPES = new Set(["SINGLE_CHOICE", "MULTIPLE_CHOICE", "TRUE_FALSE", "ORDERING", ...interactive.TYPES]);
const retryHours = (raw) =>
  (typeof raw === "number" || (typeof raw === "string" && raw.trim() !== "")) &&
  [0, 1, 24, 48].includes(Number(raw))
    ? Number(raw)
    : null;
const validQuestionLimit = (raw) =>
  (typeof raw === "number" || (typeof raw === "string" && raw.trim() !== "")) &&
  Number.isInteger(Number(raw)) &&
  Number(raw) >= 0 &&
  Number(raw) <= 10000;
const NAV_MODES = new Set(["free", "sequential"]);
const SCORE_MODES = new Set(["exact", "partial", "penalized"]);
const REVEAL = new Set(["NEVER", "AFTER_SUBMISSION", "AFTER_DEADLINE", "MANUAL"]);
const integer = (v) => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
const fail = (res, code, message) => res.status(code).json({ message });
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const isManager = (req) => ["ADMIN", "EDITOR"].includes(req.user.role);
const canManage = (req, test) =>
  req.user.role === "ADMIN" || Number(test.created_by) === Number(req.user.id);
const getIntegritySettings = asyncRoute(async (req,res) => {
  if (req.user.role !== "ADMIN") return fail(res,403,"Acces interzis.");
  res.json(await globalIntegrity(pool));
});
const saveIntegritySettings = asyncRoute(async (req,res) => {
  if (req.user.role !== "ADMIN") return fail(res,403,"Acces interzis.");
  const {policy,warning_limit} = req.body || {};
  if (!INTEGRITY_POLICIES.has(policy) || ![1,2,3,5,10].includes(warning_limit)) return fail(res,400,"Politică invalidă.");
  const r = await pool.query(`UPDATE professional_test_integrity_settings SET policy=$1,warning_limit=$2,updated_at=now() WHERE id=1 RETURNING policy,warning_limit`,[policy,warning_limit]);
  res.json(r.rows[0]);
});
async function testAccess(client, id) {
  const r = await client.query("SELECT * FROM professional_tests WHERE id=$1", [id]);
  return r.rows[0];
}
async function versionAccess(client, id, lockTest = false) {
  const r = await client.query(
    `SELECT v.*,t.created_by,t.title,t.archived_at FROM professional_test_versions v JOIN professional_tests t ON t.id=v.test_id WHERE v.id=$1${lockTest ? " FOR SHARE OF t" : ""}`,
    [id],
  );
  return r.rows[0];
}
async function questionList(client, versionId, includeCorrect = false, selectedIds = null) {
  const q = await client.query(
    "SELECT id,version_id,position,question_type,question_text,points,media_ids,interactive_config" +
      (includeCorrect ? ",explanation,legal_reference" : "") +
      " FROM professional_test_questions WHERE version_id=$1 AND ($2::bigint[] IS NULL OR id=ANY($2::bigint[])) ORDER BY position",
    [versionId, selectedIds],
  );
  const o = await client.query(
    "SELECT id,question_id,position,option_text,media_id" +
      (includeCorrect ? ",is_correct,correct_rank" : "") +
      " FROM professional_test_options WHERE question_id=ANY($1::bigint[]) ORDER BY question_id,position",
    [q.rows.map((x) => x.id)],
  );
  const optionsByQuestion = new Map();
  for (const option of o.rows) {
    const key = String(option.question_id);
    if (!optionsByQuestion.has(key)) optionsByQuestion.set(key, []);
    optionsByQuestion.get(key).push(option);
  }
  return q.rows.map(({interactive_config, ...x}) => ({
    ...x,
    interactive_config: includeCorrect ? interactive_config : interactive.publicConfig(x.question_type,interactive_config),
    options: (optionsByQuestion.get(String(x.id)) || []).sort((a,b) => includeCorrect && x.question_type === "ORDERING" ? a.correct_rank-b.correct_rank : a.position-b.position),
  }));
}

// Ordine reproductibilă pe durata încercării; nu modifică ID-urile sau răspunsurile.
// Folosim un hash criptografic determinist pentru a evita reordonarea la refresh.
const { createHash } = require("crypto");
const stableShuffle = (rows, attemptId, namespace) =>
  rows.map(row => ({row, digest:createHash("sha256").update(`${namespace}:${attemptId}:${row.id}`).digest("hex")}))
    .sort((left,right) => left.digest.localeCompare(right.digest))
    .map(({row}) => row);

async function attemptQuestionList(client, attempt, includeCorrect = false) {
  const all = await questionList(client, attempt.version_id, includeCorrect, attempt.selected_question_ids ?? null);
  if (attempt.selected_question_ids == null) return all;
  const ids = new Set(attempt.selected_question_ids.map(String));
  const selected = all.filter((q) => ids.has(String(q.id)));
  if (selected.length !== ids.size || !selected.length)
    throw new Error("Selecția întrebărilor este inconsistentă.");
  return selected;
}

async function orderedAttemptQuestions(client, attempt) {
  const version = await client.query(
    `SELECT shuffle_questions,shuffle_options FROM professional_test_versions WHERE id=$1`,
    [attempt.version_id],
  );
  if (!version.rowCount) throw new Error("Versiunea testului nu există.");
  const flags = version.rows[0];
  let questions = await attemptQuestionList(client, attempt);
  if (flags.shuffle_questions) questions = stableShuffle(questions, attempt.id, "question");
  if (flags.shuffle_options) {
    questions = questions.map((q) => ({
      ...q,
      options: stableShuffle(q.options, attempt.id, `option:${q.id}`),
    }));
  }
  return questions;
}

const createTest = asyncRoute(async (req, res) => {
  let b = req.body || {};
  if (b.profile_id) {
    const profile = await pool.query('SELECT settings FROM pt6_profiles WHERE id=$1 AND owner_id=$2',[b.profile_id,req.user.id]);
    if (!profile.rowCount) return fail(res,404,"Profil indisponibil.");
    b = {...profile.rows[0].settings,...b};
  }
  const title = String(b.title ?? "").trim();
  const category = String(b.category ?? "").trim();
  const description = String(b.description ?? "").trim();

  if (!title || title.length > 250) {
    return fail(res, 400, "Titlul trebuie să aibă maximum 250 de caractere.");
  }

  if (category.length > 100 || description.length > 10000) {
    return fail(res, 400, "Categoria sau descrierea este prea lungă.");
  }

  const duration = Number(b.duration_minutes ?? b.duration ?? 30);
  const maxAttempts = Number(b.max_attempts ?? b.maxAttempts ?? 1);
  const passing = Number(b.passing_percentage ?? b.passThreshold ?? 50);
  const maxGrade = Number(b.max_grade ?? b.maxGrade ?? 10);

  const navigationMode = b.navigation_mode ?? "free";
  const scoringMode = b.scoring_mode ?? "exact";
  const idleWarningMinutes = b.idle_warning_minutes ?? 0;
  const idleAutoFinish = b.idle_auto_finish ?? false;
  if (typeof idleAutoFinish !== "boolean" || (idleAutoFinish && !idleWarningMinutes))
    return fail(res, 400, "Regulă de inactivitate invalidă.");
  const notifyResult = b.notify_result ?? false;
  if (![0, 2, 5, 10, 15, 30].includes(idleWarningMinutes) || typeof notifyResult !== "boolean")
    return fail(res, 400, "Reguli suplimentare invalide.");
  const integrityPolicy = Object.hasOwn(b,"integrity_policy") ? b.integrity_policy : Object.hasOwn(b,"monitor_tabs") ? (b.monitor_tabs ? "AUTO_FINISH" : "OFF") : null;
  if ((Object.hasOwn(b,"monitor_tabs") && typeof b.monitor_tabs !== "boolean") || !validIntegrity(integrityPolicy)) return fail(res,400,"Politică de integritate invalidă.");
  const monitorTabs = integrityPolicy !== null && integrityPolicy !== "OFF";
  const tabWarningLimit = b.tab_warning_limit ?? 3;
  if (typeof monitorTabs !== "boolean" || ![1, 2, 3, 5, 10].includes(tabWarningLimit))
    return fail(res, 400, "Reguli de integritate invalide.");
  if (!NAV_MODES.has(navigationMode) || !SCORE_MODES.has(scoringMode))
    return fail(res, 400, "Regulă de navigare sau punctaj invalidă.");
  const questionLimit = b.question_limit ?? 0;
  if (!validQuestionLimit(questionLimit)) return fail(res, 400, "Număr de întrebări invalid.");
  const retry = retryHours(b.retry_interval_hours ?? 0);
  if (retry === null) return fail(res, 400, "Interval de reîncercare invalid.");
  const grading = b.grading_mode ?? b.grading ?? "grade-percent";
  const rounding = b.rounding_mode ?? b.rounding ?? "one-decimal";

  const reveal = b.reveal_answers ?? "AFTER_DEADLINE";

  const bool = (value, fallback) => (value === undefined ? fallback : value);

  const allowRetake = bool(b.allow_retake ?? b.allowRetake, true);
  const showGrade = bool(b.show_grade ?? b.showGrade, true);
  const showExplanations = bool(b.show_explanations ?? b.showExplanations, false);
  const shuffleQuestions = bool(b.shuffle_questions ?? b.shuffleQuestions, false);
  const shuffleOptions = bool(b.shuffle_options ?? b.shuffleAnswers, false);

  if (
    !Number.isInteger(duration) ||
    duration < 1 ||
    duration > 480 ||
    !Number.isInteger(maxAttempts) ||
    maxAttempts < 1 ||
    maxAttempts > 100 ||
    !Number.isFinite(passing) ||
    passing < 0 ||
    passing > 100 ||
    !Number.isFinite(maxGrade) ||
    maxGrade < 1 ||
    maxGrade > 10 ||
    !["grade-percent", "grade", "percent"].includes(grading) ||
    !["one-decimal", "integer", "two-decimals"].includes(rounding) ||
    !REVEAL.has(reveal) ||
    [allowRetake, showGrade, showExplanations, shuffleQuestions, shuffleOptions].some(
      (value) => typeof value !== "boolean",
    )
  ) {
    return fail(res, 400, "Setările testului sunt invalide.");
  }

  const parseDate = (value) => {
    if (value === undefined || value === null || value === "") {
      return null;
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new Error("INVALID_DATE");
    }
    return date.toISOString();
  };

  let availableFrom;
  let availableUntil;

  try {
    availableFrom = parseDate(b.available_from ?? b.availableFrom);
    availableUntil = parseDate(b.available_until ?? b.availableUntil);
  } catch {
    return fail(res, 400, "Data de disponibilitate este invalidă.");
  }

  if (availableFrom && availableUntil && new Date(availableUntil) <= new Date(availableFrom)) {
    return fail(res, 400, "Data finală trebuie să fie după data inițială.");
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const testResult = await client.query(
      `INSERT INTO professional_tests
       (title, category, description, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [title, category || null, description || null, req.user.id],
    );

    const test = testResult.rows[0];

    const versionResult = await client.query(
      `INSERT INTO professional_test_versions (
        test_id,
        version_number,
        duration_minutes,
        max_attempts,
        passing_percentage,
        reveal_answers,
        shuffle_questions,
        shuffle_options,
        available_from,
        available_until,
        max_grade,
        grading_mode,
        rounding_mode,
        allow_retake,
        show_grade,
        show_explanations, retry_interval_hours, question_limit, navigation_mode, scoring_mode, monitor_tabs, tab_warning_limit, idle_warning_minutes, notify_result, idle_auto_finish, integrity_policy
      )
      VALUES (
        $1, 1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25
      )
      RETURNING *`,
      [
        test.id,
        duration,
        maxAttempts,
        passing,
        reveal,
        shuffleQuestions,
        shuffleOptions,
        availableFrom,
        availableUntil,
        maxGrade,
        grading,
        rounding,
        allowRetake,
        showGrade,
        showExplanations,
        retry,
        Number(questionLimit),
        navigationMode,
        scoringMode,
        monitorTabs,
        tabWarningLimit,
        idleWarningMinutes,
        notifyResult,
        idleAutoFinish,
        integrityPolicy,
      ],
    );

    if (b.generation) {
      const g=b.generation;
      const bank=await client.query(`SELECT id::text,category,difficulty,question FROM professional_question_bank WHERE archived_at IS NULL AND ($1 OR created_by=$2) AND ($3 OR training_exposed_at IS NULL) ORDER BY id LIMIT 5001`,[req.user.role==='ADMIN',req.user.id,g.include_training===true]);
      if(bank.rowCount>5000)throw development.error('Banca depășește limita de generare de 5000 întrebări.');
      const plan=development.rulePlan(bank.rows,g.rules,g.mode,g.excluded||[]);
      const vid=versionResult.rows[0].id;let pos=0;
      if(plan.reduce((sum,r)=>sum+r.rows.length,0)>2000)throw development.error('Maximum 2000 întrebări în banca unei versiuni.');
      for(let i=0;i<plan.length;i++){
        const rule=plan[i];
        if(g.mode==='dynamic')await client.query('INSERT INTO pt6_rules(version_id,rule_no,quota,points,filters) VALUES($1,$2,$3,$4,$5)',[vid,i+1,rule.count,rule.points,rule.filters]);
        for(const row of rule.rows){
          const q=row.question,type=development.TYPES[q.type],media_ids=q.mediaIds||[];
          const config=interactive.advanced(type)?interactive.normalizeConfig(type,q.interactiveConfig,media_ids):null;
          const options=(q.answers||[]).map(o=>({text:o.text,correct:o.correct===true,media_id:o.mediaId||null}));
          if(!(await validateQuestionMedia(client,{question_type:type,media_ids},[...options,...interactive.mediaRefs(type,config).map(media_id=>({media_id}))])))throw development.error('Imagine indisponibilă în bancă.');
          const r=await client.query(`INSERT INTO professional_test_questions(version_id,position,question_type,question_text,explanation,legal_reference,points,media_ids,interactive_config) VALUES($1,$2,$3,$4,$5,$6,$7,$8::uuid[],$9::jsonb) RETURNING id`,[vid,++pos,type,q.text,q.explanation||null,q.legalReference||null,rule.points,media_ids,config?JSON.stringify(config):null]);
          await insertQuestionOptions(client,r.rows[0].id,type,options);
          if(g.mode==='dynamic')await client.query('INSERT INTO pt6_rule_questions VALUES($1,$2,$3)',[vid,i+1,r.rows[0].id]);
        }
      }
      await client.query('UPDATE professional_test_versions SET question_limit=0 WHERE id=$1',[vid]);
      versionResult.rows[0].question_limit=0;
    }
    await client.query("COMMIT");

    return res.status(201).json({
      message: "Testul a fost creat cu succes.",
      test,
      version: versionResult.rows[0],
    });
  } catch (error) {
    await client.query("ROLLBACK");
    if(error.status===400)return fail(res,400,error.message);
    throw error;
  } finally {
    client.release();
  }
});

const listTests = asyncRoute(async (req, res) => {
  const archiveFilter = req.query.archive || "active";

  if (!["active", "archived", "all"].includes(archiveFilter)) {
    return fail(res, 400, "Filtru de arhivare invalid.");
  }

  const result = await pool.query(
    `SELECT
       t.id,
       t.title,
       t.category,
       t.description,
       t.created_by,
       t.created_at,
       t.archived_at,
       (t.archived_at IS NOT NULL) AS is_archived,
       v.id AS version_id,
       ARRAY(SELECT pv.id FROM professional_test_versions pv WHERE pv.test_id=t.id ORDER BY pv.version_number DESC) AS history_version_ids,
       v.version_number,
       v.updated_at,
       v.status,
       v.duration_minutes,
       v.max_attempts,
       v.passing_percentage,
       v.max_grade,
       v.available_from,
       v.available_until,
       COALESCE((SELECT SUM(r.quota)::int FROM pt6_rules r WHERE r.version_id=v.id),q.question_count,0) AS question_count,
       COALESCE(q.question_count,0) AS pool_question_count,
       COALESCE(a.attempt_count, 0) AS attempt_count,
       COALESCE(ass.assignment_count, 0) AS assignment_count,
       COALESCE(ass.recipient_count, 0) AS recipient_count,
       COALESCE(ass.recipient_count, 0) AS assignments_count
     FROM professional_tests t
     LEFT JOIN LATERAL (
       SELECT *
       FROM professional_test_versions
       WHERE test_id = t.id
       ORDER BY version_number DESC
       LIMIT 1
     ) v ON TRUE
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS question_count
       FROM professional_test_questions
       WHERE version_id = v.id
     ) q ON TRUE
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS attempt_count
       FROM professional_test_attempts
       WHERE version_id = v.id
     ) a ON TRUE
     LEFT JOIN LATERAL (
       SELECT
         (SELECT COUNT(*)::int
          FROM professional_test_assignments pa
          WHERE pa.version_id = v.id
            AND pa.revoked_at IS NULL) AS assignment_count,
         (SELECT COUNT(*)::int
          FROM users u
          WHERE u.is_active = true
            AND EXISTS (
              SELECT 1
              FROM professional_test_assignments pa
              WHERE pa.version_id = v.id
                AND pa.revoked_at IS NULL
                AND (
                  pa.target_type = 'ALL'
                  OR (pa.target_type = 'USER' AND pa.user_id = u.id)
                  OR (pa.target_type = 'GROUP' AND EXISTS (
                    SELECT 1
                    FROM professional_test_group_members gm
                    WHERE gm.group_id = pa.group_id
                      AND gm.user_id = u.id
                  ))
                )
            )) AS recipient_count
     ) ass ON TRUE
    WHERE (
    $3 = 'all'
    OR ($3 = 'active' AND t.archived_at IS NULL)
    OR ($3 = 'archived' AND t.archived_at IS NOT NULL)
  )
  AND (
    $1 = 'ADMIN'
    OR t.created_by = $2
  )
     ORDER BY t.created_at DESC
     LIMIT 200`,
    [req.user.role, req.user.id, archiveFilter],
  );

  return res.json({
    tests: result.rows,
  });
});

// Citire setări versiune: acces doar administratorului sau creatorului testului.

const getVersion = asyncRoute(async (req, res) => {
  const id = integer(req.params.versionId);

  if (!id) {
    return fail(res, 400, "ID versiune invalid.");
  }

  const result = await pool.query(
    `SELECT
       v.*,
       t.title,
       t.category,
       t.description,
       t.created_by,
       t.archived_at
     FROM professional_test_versions v
     JOIN professional_tests t ON t.id = v.test_id
     WHERE v.id = $1`,
    [id],
  );

  const version = result.rows[0];

  if (!version) {
  return fail(res, 404, "Versiunea nu există.");

  }

  if (!canManage(req, version)) {
    return fail(res, 403, "Acces interzis.");
  }

  const rules = await pool.query('SELECT rule_no,quota,points,filters FROM pt6_rules WHERE version_id=$1 ORDER BY rule_no',[id]);
  version.generation_rules=rules.rows;
  return res.json({ version });
});

// Actualizare atomică a întrebării și a tuturor variantelor sale, doar în DRAFT.
const validMediaId = x => typeof x === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
async function validateQuestionMedia(client,b,options) {
  const ids=b.media_ids ?? [];
  if(!Array.isArray(ids)||ids.length>6||ids.some(x=>!validMediaId(x))||options.some(x=>x.media_id!=null&&!validMediaId(x.media_id))) return false;
  if(b.question_type==='TRUE_FALSE' && options.some(x=>x.media_id)) return false;
  const refs=[...new Set([...ids,...options.map(x=>x.media_id).filter(Boolean)].map(x=>x.toLowerCase()))];
  if(!refs.length)return true;
  const r=await client.query('SELECT id FROM professional_test_media WHERE id=ANY($1::uuid[])',[refs]);
  return r.rowCount===refs.length;
}
// The correct sequence is private; neither IDs nor public positions encode it.
async function insertQuestionOptions(client, questionId, type, options) {
  const rows = options.map((o,i)=>({...o, rank:type === "ORDERING" ? i+1 : null}));
  if (type === "ORDERING") {
    const { randomInt } = require("node:crypto");
    for(let i=rows.length-1;i>0;i--){const j=randomInt(i+1);[rows[i],rows[j]]=[rows[j],rows[i]];}
  }
  for(let i=0;i<rows.length;i++) {
    const o=rows[i];
    await client.query("INSERT INTO professional_test_options(question_id,position,option_text,is_correct,media_id,correct_rank) VALUES($1,$2,$3,$4,$5,$6)", [questionId,i+1,o.text,type === "ORDERING" || o.correct,o.media_id,o.rank]);
  }
}
const editQuestion = asyncRoute(async (req, res) => {
  const versionId = integer(req.params.versionId);
  const questionId = integer(req.params.questionId);
  const b = req.body || {};
  if (
    !versionId ||
    !questionId ||
    !VALID_TYPES.has(b.question_type) ||
    !String(b.question_text || "").trim() ||
    !Array.isArray(b.options) ||
    (interactive.advanced(b.question_type) ? b.options.length !== 0 : b.options.length < 2 || b.options.length > 12)
  )
    return fail(res, 400, "Întrebare invalidă.");
  const options = b.options.map((x) => ({
    text: String(x?.option_text || "").trim(),
    correct: x?.is_correct === true,
    media_id: x?.media_id ?? null,
  }));
  const correct = options.filter((x) => x.correct).length;
  const points = Number(b.points ?? 1);
  if (
    options.some((x) => !x.text) ||
    (!interactive.advanced(b.question_type) && b.question_type !== "ORDERING" && (correct < 1 || (b.question_type !== "MULTIPLE_CHOICE" && correct !== 1))) ||
    (b.question_type === "TRUE_FALSE" && options.length !== 2) ||
    !Number.isFinite(points) ||
    points <= 0 ||
    points > 1000
  )
    return fail(res, 400, "Variantele sau punctajul sunt invalide.");
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const vr = await c.query(
      `SELECT v.status,t.created_by,t.archived_at FROM professional_test_versions v
       JOIN professional_tests t ON t.id=v.test_id WHERE v.id=$1 FOR UPDATE OF v FOR SHARE OF t`,
      [versionId],
    );
    const v = vr.rows[0];
    if (!v || v.archived_at) {
      await c.query("ROLLBACK");
      return fail(res, 404, "Versiunea nu există.");
    }
    if (!canManage(req, v)) {
      await c.query("ROLLBACK");
      return fail(res, 403, "Acces interzis.");
    }
    if (v.status !== "DRAFT") {
      await c.query("ROLLBACK");
      return fail(res, 409, "Versiunea publicată nu poate fi modificată.");
    }
    let interactiveConfig = null;
    if (interactive.advanced(b.question_type)) {
      try { interactiveConfig = interactive.normalizeConfig(b.question_type,b.interactive_config,b.media_ids ?? []); }
      catch (error) { await c.query("ROLLBACK"); return fail(res,400,error.message); }
    }
    const linkedMedia = interactive.mediaRefs(b.question_type,interactiveConfig).map(media_id=>({media_id}));
    if (!(await validateQuestionMedia(c,b,[...options,...linkedMedia]))) { await c.query("ROLLBACK"); return fail(res,400,"Referințe multimedia invalide."); }
    const updated = await c.query(
      `UPDATE professional_test_questions SET question_type=$3,question_text=$4,
       explanation=$5,legal_reference=$6,points=$7,media_ids=$8::uuid[],interactive_config=$9::jsonb
       WHERE id=$1 AND version_id=$2 RETURNING *`,
      [
        questionId,
        versionId,
        b.question_type,
        b.question_text.trim(),
        b.explanation || null,
        b.legal_reference || null,
        points,
        b.media_ids ?? [],
        interactiveConfig === null ? null : JSON.stringify(interactiveConfig),
      ],
    );
    if (!updated.rowCount) {
      await c.query("ROLLBACK");
      return fail(res, 404, "Întrebarea nu există.");
    }
    // Întrebările publicate nu se modifică; variantele din ciornă pot fi recreate.
    await c.query("DELETE FROM professional_test_options WHERE question_id=$1", [questionId]);
    await insertQuestionOptions(c,questionId,b.question_type,options);
    await c.query("COMMIT");
    res.json({ question: updated.rows[0] });
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
});

const deleteQuestion = asyncRoute(async (req, res) => {
  const versionId = integer(req.params.versionId);
  const questionId = integer(req.params.questionId);
  if (!versionId || !questionId) return fail(res, 400, "ID invalid.");
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const vr = await c.query(
      `SELECT v.status,t.created_by,t.archived_at FROM professional_test_versions v
       JOIN professional_tests t ON t.id=v.test_id WHERE v.id=$1 FOR UPDATE OF v FOR SHARE OF t`,
      [versionId],
    );
    const v = vr.rows[0];
    if (!v || v.archived_at) {
      await c.query("ROLLBACK");
      return fail(res, 404, "Versiunea nu există.");
    }
    if (!canManage(req, v)) {
      await c.query("ROLLBACK");
      return fail(res, 403, "Acces interzis.");
    }
    if (v.status !== "DRAFT") {
      await c.query("ROLLBACK");
      return fail(res, 409, "Versiunea publicată nu poate fi modificată.");
    }
    const q = await c.query(
      "SELECT id FROM professional_test_questions WHERE id=$1 AND version_id=$2",
      [questionId, versionId],
    );
    if (!q.rowCount) {
      await c.query("ROLLBACK");
      return fail(res, 404, "Întrebarea nu există.");
    }
    await c.query("DELETE FROM professional_test_options WHERE question_id=$1", [questionId]);
    await c.query("DELETE FROM professional_test_questions WHERE id=$1 AND version_id=$2", [
      questionId,
      versionId,
    ]);
    await c.query("COMMIT");
    res.json({ deleted: true });
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
});

const updateDraft = asyncRoute(async (req, res) => {
  const id = integer(req.params.versionId);
  if (!id) return fail(res, 400, "ID invalid.");

  const b = req.body || {};
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query(
      `SELECT v.*, t.created_by, t.archived_at
       FROM professional_test_versions v
       JOIN professional_tests t ON t.id = v.test_id
       WHERE v.id = $1
       FOR UPDATE OF v FOR SHARE OF t`,
      [id],
    );

    const v = result.rows[0];

    if (!v || v.archived_at) {
      await client.query("ROLLBACK");
      return fail(res, 404, "Versiunea nu există.");
    }

    if (!canManage(req, v)) {
      await client.query("ROLLBACK");
      return fail(res, 403, "Acces interzis.");
    }

    if (v.status !== "DRAFT") {
      await client.query("ROLLBACK");
      return fail(res, 409, "Versiunea publicată nu poate fi modificată.");
    }

    const value = (snake, camel, fallback) => b[snake] ?? b[camel] ?? fallback;

    const duration = Number(value("duration_minutes", "duration", v.duration_minutes));

    const maxAttempts = Number(value("max_attempts", "maxAttempts", v.max_attempts));

    const passing = Number(value("passing_percentage", "passThreshold", v.passing_percentage));

    const maxGrade = Number(value("max_grade", "maxGrade", v.max_grade));

    const navigationMode = b.navigation_mode ?? v.navigation_mode;
    const scoringMode = b.scoring_mode ?? v.scoring_mode;
    const idleWarningMinutes = b.idle_warning_minutes ?? v.idle_warning_minutes;
    const idleAutoFinish = b.idle_auto_finish ?? v.idle_auto_finish;
    if (typeof idleAutoFinish !== "boolean" || (idleAutoFinish && !idleWarningMinutes)) {
      await client.query("ROLLBACK");
      return fail(res, 400, "Regulă de inactivitate invalidă.");
    }
    const notifyResult = b.notify_result ?? v.notify_result;
    if (![0, 2, 5, 10, 15, 30].includes(idleWarningMinutes) || typeof notifyResult !== "boolean") {
      await client.query("ROLLBACK");
      return fail(res, 400, "Reguli suplimentare invalide.");
    }
    const integrityPolicy = Object.hasOwn(b,"integrity_policy") ? b.integrity_policy : Object.hasOwn(b,"monitor_tabs") ? (b.monitor_tabs ? "AUTO_FINISH" : "OFF") : v.integrity_policy;
    if ((Object.hasOwn(b,"monitor_tabs") && typeof b.monitor_tabs !== "boolean") || !validIntegrity(integrityPolicy)) { await client.query("ROLLBACK"); return fail(res,400,"Politică de integritate invalidă."); }
    const monitorTabs = integrityPolicy !== null && integrityPolicy !== "OFF";
    const tabWarningLimit = b.tab_warning_limit ?? v.tab_warning_limit;
    if (typeof monitorTabs !== "boolean" || ![1, 2, 3, 5, 10].includes(tabWarningLimit)) {
      await client.query("ROLLBACK");
      return fail(res, 400, "Reguli de integritate invalide.");
    }
    if (!NAV_MODES.has(navigationMode) || !SCORE_MODES.has(scoringMode)) {
      await client.query("ROLLBACK");
      return fail(res, 400, "Regulă de navigare sau punctaj invalidă.");
    }
    const questionLimit = b.question_limit ?? v.question_limit;
    if (!validQuestionLimit(questionLimit)) {
      await client.query("ROLLBACK");
      return fail(res, 400, "Număr de întrebări invalid.");
    }
    const retry = retryHours(b.retry_interval_hours ?? v.retry_interval_hours);
    if (retry === null) {
      await client.query("ROLLBACK");
      return fail(res, 400, "Interval de reîncercare invalid.");
    }
    const grading = value("grading_mode", "grading", v.grading_mode);

    const rounding = value("rounding_mode", "rounding", v.rounding_mode);

    const reveal = b.reveal_answers ?? v.reveal_answers;

    const bool = (snake, camel, fallback) => {
      const x = value(snake, camel, fallback);
      return typeof x === "boolean" ? x : null;
    };

    const allowRetake = bool("allow_retake", "allowRetake", v.allow_retake);
    const showGrade = bool("show_grade", "showGrade", v.show_grade);
    const showExplanations = bool("show_explanations", "showExplanations", v.show_explanations);
    const shuffleQuestions = bool("shuffle_questions", "shuffleQuestions", v.shuffle_questions);
    const shuffleOptions = bool("shuffle_options", "shuffleAnswers", v.shuffle_options);

    if (
      !Number.isInteger(duration) ||
      duration < 1 ||
      duration > 480 ||
      !Number.isInteger(maxAttempts) ||
      maxAttempts < 1 ||
      maxAttempts > 100 ||
      !Number.isFinite(passing) ||
      passing < 0 ||
      passing > 100 ||
      !Number.isFinite(maxGrade) ||
      maxGrade < 1 ||
      maxGrade > 10 ||
      !["grade-percent", "grade", "percent"].includes(grading) ||
      !["one-decimal", "integer", "two-decimals"].includes(rounding) ||
      !REVEAL.has(reveal) ||
      [allowRetake, showGrade, showExplanations, shuffleQuestions, shuffleOptions].some(
        (x) => x === null,
      )
    ) {
      await client.query("ROLLBACK");
      return fail(res, 400, "Setările testului sunt invalide.");
    }

    const parseDate = (raw) => {
      if (raw === null || raw === "") return null;
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) {
        throw new Error("INVALID_DATE");
      }
      return date.toISOString();
    };

    let availableFrom;
    let availableUntil;

    try {
      availableFrom = parseDate(value("available_from", "availableFrom", v.available_from));
      availableUntil = parseDate(value("available_until", "availableUntil", v.available_until));
    } catch {
      await client.query("ROLLBACK");
      return fail(res, 400, "Data de disponibilitate este invalidă.");
    }

    if (availableFrom && availableUntil && new Date(availableUntil) <= new Date(availableFrom)) {
      await client.query("ROLLBACK");
      return fail(res, 400, "Data finală trebuie să fie după data inițială.");
    }

    const updated = await client.query(
      `UPDATE professional_test_versions
       SET duration_minutes = $2,
           max_attempts = $3,
           passing_percentage = $4,
           reveal_answers = $5,
           shuffle_questions = $6,
           shuffle_options = $7,
           available_from = $8,
           available_until = $9,
           max_grade = $10,
           grading_mode = $11,
           rounding_mode = $12,
           allow_retake = $13,
           show_grade = $14,
           show_explanations = $15,
           retry_interval_hours = $16,
           question_limit = $17,
           navigation_mode = $18,
           scoring_mode = $19,
           monitor_tabs = $20, tab_warning_limit = $21, idle_warning_minutes = $22, notify_result = $23, idle_auto_finish = $24, integrity_policy = $25,
           updated_at = NOW()
       WHERE id = $1 AND status = 'DRAFT'
       RETURNING *`,
      [
        id,
        duration,
        maxAttempts,
        passing,
        reveal,
        shuffleQuestions,
        shuffleOptions,
        availableFrom,
        availableUntil,
        maxGrade,
        grading,
        rounding,
        allowRetake,
        showGrade,
        showExplanations,
        retry,
        Number(questionLimit),
        navigationMode,
        scoringMode,
        monitorTabs,
        tabWarningLimit,
        idleWarningMinutes,
        notifyResult,
        idleAutoFinish,
        integrityPolicy,
      ],
    );

    if (!updated.rowCount) {
      await client.query("ROLLBACK");
      return fail(res, 409, "Ciorna nu mai poate fi modificată.");
    }

    // Actualizăm și informațiile generale ale testului.
    // Câmpurile neincluse în cerere își păstrează valorile.

    const title = b.title === undefined ? undefined : String(b.title).trim();

    const category = b.category === undefined ? undefined : String(b.category ?? "").trim();

    const description =
      b.description === undefined ? undefined : String(b.description ?? "").trim();

    if (
      (title !== undefined && (title.length === 0 || title.length > 250)) ||
      (category !== undefined && category.length > 100) ||
      (description !== undefined && description.length > 10000)
    ) {
      await client.query("ROLLBACK");
      return fail(res, 400, "Titlul, categoria sau descrierea este invalidă.");
    }

    const testResult = await client.query(
      `UPDATE professional_tests
       SET title = COALESCE($2, title),
           category = CASE
             WHEN $3::boolean THEN $4
             ELSE category
           END,
           description = CASE
             WHEN $5::boolean THEN $6
             ELSE description
           END
       WHERE id = $1
       RETURNING *`,
      [
        v.test_id,
        title ?? null,
        category !== undefined,
        category === "" ? null : category,
        description !== undefined,
        description === "" ? null : description,
      ],
    );

    if (!testResult.rowCount) {
      await client.query("ROLLBACK");
      return fail(res, 404, "Testul nu există.");
    }

    await client.query("COMMIT");

    return res.json({
      message: "Ciorna a fost salvată cu succes.",
      test: testResult.rows[0],
      version: updated.rows[0],
    });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

const saveQuestion = asyncRoute(async (req, res) => {
  const versionId = integer(req.params.versionId),
    b = req.body;
  if (
    !versionId ||
    !VALID_TYPES.has(b.question_type) ||
    !String(b.question_text || "").trim() ||
    !Array.isArray(b.options) ||
    (interactive.advanced(b.question_type) ? b.options.length !== 0 : b.options.length < 2 || b.options.length > 12)
  )
    return fail(res, 400, "Întrebare invalidă.");
  const options = b.options.map((x) => ({
    text: String(x.option_text || "").trim(),
    correct: x.is_correct === true,
    media_id: x.media_id ?? null,
  }));
  const count = options.filter((x) => x.correct).length;
  if (
    options.some((x) => !x.text) ||
    (!interactive.advanced(b.question_type) && b.question_type !== "ORDERING" && (count < 1 || (b.question_type !== "MULTIPLE_CHOICE" && count !== 1))) ||
    (b.question_type === "TRUE_FALSE" && options.length !== 2)
  )
    return fail(res, 400, "Variantele sau răspunsurile corecte sunt invalide.");
  const points = Number(b.points ?? 1);
  if (!Number.isFinite(points) || points <= 0 || points > 1000)
    return fail(res, 400, "Punctaj invalid.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const v = await client.query(
      `SELECT v.*,t.created_by,t.archived_at FROM professional_test_versions v JOIN professional_tests t ON t.id=v.test_id WHERE v.id=$1 FOR UPDATE OF v FOR SHARE OF t`,
      [versionId],
    );
    if (!v.rowCount || v.rows[0].archived_at) {
      await client.query("ROLLBACK");
      return fail(res, 404, "Versiunea nu există.");
    }
    if (!canManage(req, v.rows[0])) {
      await client.query("ROLLBACK");
      return fail(res, 403, "Acces interzis.");
    }
    if (v.rows[0].status !== "DRAFT") {
      await client.query("ROLLBACK");
      return fail(res, 409, "Versiune blocată.");
    }
    let interactiveConfig = null;
    if (interactive.advanced(b.question_type)) {
      try { interactiveConfig = interactive.normalizeConfig(b.question_type,b.interactive_config,b.media_ids ?? []); }
      catch (error) { await client.query("ROLLBACK"); return fail(res,400,error.message); }
    }
    const linkedMedia = interactive.mediaRefs(b.question_type,interactiveConfig).map(media_id=>({media_id}));
    if (!(await validateQuestionMedia(client,b,[...options,...linkedMedia]))) { await client.query("ROLLBACK"); return fail(res,400,"Referințe multimedia invalide."); }
    const pos = await client.query(
      "SELECT COALESCE(MAX(position),0)+1 AS n FROM professional_test_questions WHERE version_id=$1",
      [versionId],
    );
    const q = await client.query(
      `INSERT INTO professional_test_questions(version_id,position,question_type,question_text,explanation,legal_reference,points,media_ids,interactive_config) VALUES($1,$2,$3,$4,$5,$6,$7,$8::uuid[],$9::jsonb) RETURNING *`,
      [
        versionId,
        pos.rows[0].n,
        b.question_type,
        b.question_text.trim(),
        b.explanation || null,
        b.legal_reference || null,
        points,
        b.media_ids ?? [],
        interactiveConfig === null ? null : JSON.stringify(interactiveConfig),
      ],
    );
    await insertQuestionOptions(client,q.rows[0].id,b.question_type,options);
    await client.query("COMMIT");
    res.status(201).json({ question: q.rows[0] });
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
});

const duplicateQuestion = asyncRoute(async (req, res) => {
  const versionId = integer(req.params.versionId);
  const questionId = integer(req.params.questionId);

  if (!versionId || !questionId) {
    return fail(res, 400, "ID invalid.");
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const versionResult = await client.query(
      `SELECT v.status, t.created_by, t.archived_at
       FROM professional_test_versions v
       JOIN professional_tests t ON t.id = v.test_id
       WHERE v.id = $1
       FOR UPDATE OF v FOR SHARE OF t`,
      [versionId],
    );

    const version = versionResult.rows[0];

    if (!version || version.archived_at) {
      await client.query("ROLLBACK");
      return fail(res, 404, "Versiunea nu există.");
    }

    if (!canManage(req, version)) {
      await client.query("ROLLBACK");
      return fail(res, 403, "Acces interzis.");
    }

    if (version.status !== "DRAFT") {
      await client.query("ROLLBACK");
      return fail(res, 409, "Doar întrebările din ciornă pot fi duplicate.");
    }

    const originalResult = await client.query(
      `SELECT *
       FROM professional_test_questions
       WHERE id = $1 AND version_id = $2`,
      [questionId, versionId],
    );

    const original = originalResult.rows[0];

    if (!original) {
      await client.query("ROLLBACK");
      return fail(res, 404, "Întrebarea nu există.");
    }

    const positionResult = await client.query(
      `SELECT COALESCE(MAX(position), 0) + 1 AS next_position
       FROM professional_test_questions
       WHERE version_id = $1`,
      [versionId],
    );

    const nextPosition = Number(positionResult.rows[0].next_position);

    const duplicatedResult = await client.query(
      `INSERT INTO professional_test_questions (
        version_id,
        position,
        question_type,
        question_text,
        explanation,
        legal_reference,
        points, media_ids, interactive_config
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::uuid[], $9::jsonb)
      RETURNING *`,
      [
        versionId,
        nextPosition,
        original.question_type,
        original.question_text,
        original.explanation,
        original.legal_reference,
        original.points,
        original.media_ids ?? [],
        original.interactive_config == null ? null : JSON.stringify(original.interactive_config),
      ],
    );

    const duplicated = duplicatedResult.rows[0];

    await client.query(
      `INSERT INTO professional_test_options (
        question_id,
        position,
        option_text,
        is_correct, media_id, correct_rank
      )
      SELECT
        $1,
        position,
        option_text,
        is_correct, media_id, correct_rank
      FROM professional_test_options
      WHERE question_id = $2
      ORDER BY position`,
      [duplicated.id, questionId],
    );

    const optionsResult = await client.query(
      `SELECT *
       FROM professional_test_options
       WHERE question_id = $1
       ORDER BY correct_rank NULLS LAST, position`,
      [duplicated.id],
    );

    await client.query("COMMIT");

    return res.status(201).json({
      message: "Întrebarea a fost duplicată.",
      question: {
        ...duplicated,
        options: optionsResult.rows,
      },
    });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

const getQuestions = asyncRoute(async (req, res) => {
  const id = integer(req.params.versionId);
  if (!id) return fail(res, 400, "ID invalid.");
  const v = await versionAccess(pool, id);
  if (!v) return fail(res, 404, "Versiunea nu există.");
  if (!canManage(req, v)) return fail(res, 403, "Acces interzis.");
  res.json({ questions: await questionList(pool, id, true) });
});
const publish = asyncRoute(async (req, res) => {
  const id = integer(req.params.versionId);
  if (!id) return fail(res, 400, "ID invalid.");
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const r = await c.query(
      `SELECT v.*,t.created_by,t.archived_at FROM professional_test_versions v JOIN professional_tests t ON t.id=v.test_id WHERE v.id=$1 FOR UPDATE OF v FOR SHARE OF t`,
      [id],
    );
    const v = r.rows[0];
    if (!v || v.archived_at) {
      await c.query("ROLLBACK");
      return fail(res, 404, "Versiunea nu există.");
    }
    if (!canManage(req, v)) {
      await c.query("ROLLBACK");
      return fail(res, 403, "Acces interzis.");
    }
    if (v.status !== "DRAFT") {
      await c.query("ROLLBACK");
      return fail(res, 409, "Versiunea nu este ciornă.");
    }
    const invalid = await c.query(
      `SELECT q.id FROM professional_test_questions q LEFT JOIN professional_test_options o ON o.question_id=q.id WHERE q.version_id=$1 AND q.question_type IN ('SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE','ORDERING') GROUP BY q.id,q.question_type HAVING COUNT(o.id)<2 OR SUM(CASE WHEN o.is_correct THEN 1 ELSE 0 END)<1 OR (q.question_type IN ('SINGLE_CHOICE','TRUE_FALSE') AND SUM(CASE WHEN o.is_correct THEN 1 ELSE 0 END)<>1) OR (q.question_type='TRUE_FALSE' AND COUNT(o.id)<>2) OR (q.question_type='ORDERING' AND (COUNT(o.correct_rank)<>COUNT(o.id) OR COUNT(DISTINCT o.correct_rank)<>COUNT(o.id) OR MIN(o.correct_rank)<>1 OR MAX(o.correct_rank)<>COUNT(o.id)))`,
      [id],
    );
    const cnt = await c.query(
      "SELECT COUNT(*)::int AS n FROM professional_test_questions WHERE version_id=$1",
      [id],
    );
    if (Number(v.question_limit) > cnt.rows[0].n) {
      await c.query("ROLLBACK");
      return fail(res, 400, "Numărul de întrebări selectate depășește banca disponibilă.");
    }
    const ruleCheck=await c.query(`SELECT r.rule_no FROM pt6_rules r LEFT JOIN pt6_rule_questions m ON m.version_id=r.version_id AND m.rule_no=r.rule_no LEFT JOIN professional_test_questions q ON q.id=m.question_id AND q.version_id=r.version_id WHERE r.version_id=$1 GROUP BY r.rule_no,r.quota,r.points HAVING count(q.id)<r.quota OR bool_or(q.points<>r.points)`,[id]);
    const hasRules=await c.query('SELECT 1 FROM pt6_rules WHERE version_id=$1 LIMIT 1',[id]);
    if(ruleCheck.rowCount || (hasRules.rowCount && (Number(v.question_limit)!==0 || (await c.query('SELECT count(*)::int AS n FROM pt6_rule_questions WHERE version_id=$1',[id])).rows[0].n!==cnt.rows[0].n))){await c.query('ROLLBACK');return fail(res,400,'Regulile dinamice nu mai corespund întrebărilor sau punctajului.');}
    const structured = await c.query("SELECT question_type,interactive_config,media_ids FROM professional_test_questions WHERE version_id=$1 AND question_type=ANY($2::text[])",[id,interactive.TYPES]);
    for(const q of structured.rows) {
      try {
        const config=interactive.normalizeConfig(q.question_type,q.interactive_config,q.media_ids || []);
        if(!(await validateQuestionMedia(c,q,interactive.mediaRefs(q.question_type,config).map(media_id=>({media_id}))))) throw new Error("Imagine indisponibilă.");
      } catch(error) { await c.query("ROLLBACK"); return fail(res,400,error.message); }
    }
    if (invalid.rowCount || !cnt.rows[0].n) {
      await c.query("ROLLBACK");
      return fail(res, 400, "Testul trebuie să conțină întrebări valide.");
    }
    await c.query(
      `UPDATE professional_test_versions SET status='PUBLISHED',published_at=now(),updated_at=now() WHERE id=$1`,
      [id],
    );
    await c.query("COMMIT");
    res.json({ message: "Versiune publicată." });
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
});
const newVersion = asyncRoute(async (req, res) => {
  const testId = integer(req.params.testId);
  if (!testId) return fail(res, 400, "ID invalid.");
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const t = await c.query("SELECT * FROM professional_tests WHERE id=$1 FOR UPDATE", [testId]);
    if (!t.rowCount || t.rows[0].archived_at) {
      await c.query("ROLLBACK");
      return fail(res, 404, "Test inexistent.");
    }
    if (!canManage(req, t.rows[0])) {
      await c.query("ROLLBACK");
      return fail(res, 403, "Acces interzis.");
    }
    const old = await c.query(
      "SELECT * FROM professional_test_versions WHERE test_id=$1 ORDER BY version_number DESC LIMIT 1",
      [testId],
    );
    if (!old.rowCount || old.rows[0].status === "DRAFT") {
      await c.query("ROLLBACK");
      return fail(res, 409, "Există deja o ciornă sau lipsește versiunea inițială.");
    }
    const v = old.rows[0];
    const n = await c.query(
      `INSERT INTO professional_test_versions(
         test_id,version_number,duration_minutes,max_attempts,passing_percentage,
         reveal_answers,shuffle_questions,shuffle_options,available_from,available_until,
         max_grade,grading_mode,rounding_mode,allow_retake,show_grade,show_explanations,retry_interval_hours,question_limit,navigation_mode,scoring_mode,monitor_tabs,tab_warning_limit,idle_warning_minutes,notify_result,idle_auto_finish,integrity_policy
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26) RETURNING *`,
      [
        testId,
        v.version_number + 1,
        v.duration_minutes,
        v.max_attempts,
        v.passing_percentage,
        v.reveal_answers,
        v.shuffle_questions,
        v.shuffle_options,
        v.available_from,
        v.available_until,
        v.max_grade,
        v.grading_mode,
        v.rounding_mode,
        v.allow_retake,
        v.show_grade,
        v.show_explanations,
        v.retry_interval_hours,
        v.question_limit,
        v.navigation_mode,
        v.scoring_mode,
        v.monitor_tabs,
        v.tab_warning_limit,
        v.idle_warning_minutes,
        v.notify_result,
        v.idle_auto_finish,
        v.integrity_policy,
      ],
    );
    const qs = await questionList(c, v.id, true);
    await c.query('INSERT INTO pt6_rules(version_id,rule_no,quota,points,filters) SELECT $2,rule_no,quota,points,filters FROM pt6_rules WHERE version_id=$1',[v.id,n.rows[0].id]);
    for (const q of qs) {
      const x = await c.query(
        `INSERT INTO professional_test_questions(version_id,position,question_type,question_text,explanation,legal_reference,points,media_ids,interactive_config) VALUES($1,$2,$3,$4,$5,$6,$7,$8::uuid[],$9::jsonb) RETURNING id`,
        [
          n.rows[0].id,
          q.position,
          q.question_type,
          q.question_text,
          q.explanation,
          q.legal_reference,
          q.points,
          q.media_ids ?? [],
          q.interactive_config == null ? null : JSON.stringify(q.interactive_config),
        ],
      );
      await c.query('INSERT INTO pt6_rule_questions(version_id,rule_no,question_id) SELECT $2,rule_no,$3 FROM pt6_rule_questions WHERE version_id=$1 AND question_id=$4',[v.id,n.rows[0].id,x.rows[0].id,q.id]);
      for (const o of [...q.options].sort((a,b)=>a.position-b.position))
        await c.query(
          "INSERT INTO professional_test_options(question_id,position,option_text,is_correct,media_id,correct_rank) VALUES($1,$2,$3,$4,$5,$6)",
          [x.rows[0].id, o.position, o.option_text, o.is_correct, o.media_id, o.correct_rank],
        );
    }
    await c.query("COMMIT");
    res.status(201).json({ version: n.rows[0] });
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
});
const eligibleUsers = asyncRoute(async (req, res) => {
  const r = await pool.query(
    "SELECT id,full_name,username FROM users WHERE is_active=true ORDER BY full_name LIMIT 1000",
  );
  res.json({ users: r.rows });
});
const assign = asyncRoute(async (req, res) => {
  const id = integer(req.params.versionId),
    type = req.body.target_type,
    userId = integer(req.body.user_id),
    groupId = integer(req.body.group_id);
  if (
    !id ||
    !["USER", "GROUP", "ALL"].includes(type) ||
    (type === "USER" && !userId) ||
    (type === "GROUP" && !groupId)
  )
    return fail(res, 400, "Atribuire invalidă.");
  const v = await versionAccess(pool, id);
  if (!v || v.archived_at) return fail(res, 404, "Versiune inexistentă.");
  if (!canManage(req, v)) return fail(res, 403, "Acces interzis.");
  if (v.status !== "PUBLISHED")
    return fail(res, 409, "Doar versiunile publicate pot fi atribuite.");
  const requestKey = req.body.request_key ?? null;
  const allowRepeat = req.body.allow_repeat === true;
  if (requestKey !== null && (typeof requestKey !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestKey)))
    return fail(res, 400, "Identificator de cerere invalid.");
  if (allowRepeat && !requestKey)
    return fail(res, 400, "Reatribuirea necesită un identificator unic al cererii.");
  const options = {
    notify_on_assignment: req.body.notify_on_assignment !== false,
    send_reminder: req.body.send_reminder === true,
    reminder_hours: Number(req.body.reminder_hours ?? 24),
    block_after_expiry: req.body.block_after_expiry !== false,
    allow_retake: req.body.allow_retake !== false,
    show_in_assigned_tests: req.body.show_in_assigned_tests !== false,
  };
  if (
    ![24, 48, 72].includes(options.reminder_hours) ||
    Object.entries(options).some(
      ([key, value]) => key !== "reminder_hours" && typeof value !== "boolean",
    )
  )
    return fail(res, 400, "Opțiuni de atribuire invalide.");
  const from = req.body.available_from ? new Date(req.body.available_from) : null;
  const until = req.body.deadline_at ? new Date(req.body.deadline_at) : null;
  if (
    !from ||
    !until ||
    !Number.isFinite(from.getTime()) ||
    !Number.isFinite(until.getTime()) ||
    until <= from ||
    until.getTime() <= Date.now()
  )
    return fail(res, 400, "Perioada atribuirii este invalidă sau a expirat.");
  const target = type === "USER" ? userId : null,
    group = type === "GROUP" ? groupId : null;
  if (type === "USER") {
    const u = await pool.query("SELECT id FROM users WHERE id=$1 AND is_active=true", [userId]);
    if (!u.rowCount) return fail(res, 400, "Utilizator inactiv sau inexistent.");
  }
  if (type === "GROUP") {
    const g = await pool.query(
      `
      SELECT g.id, EXISTS (
        SELECT 1 FROM professional_test_group_members gm
        JOIN users u ON u.id=gm.user_id AND u.is_active=true
        WHERE gm.group_id=g.id
      ) AS has_active_members
      FROM professional_test_groups g WHERE g.id=$1
    `,
      [groupId],
    );
    if (!g.rowCount) return fail(res, 400, "Grup inexistent.");
    if (!g.rows[0].has_active_members) return fail(res, 400, "Grupul nu are membri activi.");
  }
  const client = await pool.connect();
  let r;
  try {
    await client.query("BEGIN");
    const current = await versionAccess(client, id, true);
    if (!current || current.archived_at || current.status !== "PUBLISHED" || !canManage(req, current)) {
      await client.query("ROLLBACK");
      return fail(res, 409, "Testul nu mai este disponibil pentru atribuire.");
    }
    // Serialize assignment creation per version, including concurrent administrators.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`professional-assignment:${id}`]);
    const fingerprint = JSON.stringify([id, type, target, group, req.user.id,
      from.toISOString(), until.toISOString(), options, allowRepeat]);
    if (requestKey) {
      const previous = await client.query(
        `SELECT * FROM professional_test_assignments WHERE request_key=$1::uuid`,
        [requestKey],
      );
      if (previous.rowCount) {
        if (previous.rows[0].request_fingerprint !== fingerprint) {
          await client.query("ROLLBACK");
          return fail(res, 409, "Identificatorul cererii a fost deja utilizat pentru alte date.");
        }
        await client.query("COMMIT");
        const { request_fingerprint, request_key, ...assignment } = previous.rows[0];
        return res.status(200).json({ assignment, replayed: true });
      }
    }
    // Require explicit confirmation for overlapping, non-revoked assignments
    // to the same target (USER/GROUP/ALL). Historical rows are never altered.
    if (!allowRepeat) {
      const existing = await client.query(
        `SELECT id FROM professional_test_assignments
         WHERE version_id=$1 AND target_type=$2
           AND user_id IS NOT DISTINCT FROM $3::integer
           AND group_id IS NOT DISTINCT FROM $4::bigint
           AND revoked_at IS NULL
           AND (NOT block_after_expiry OR deadline_at IS NULL OR deadline_at > $5::timestamptz)
           AND (NOT $7::boolean OR available_from IS NULL OR available_from < $6::timestamptz)
         LIMIT 1`,
        [id, type, target, group, from.toISOString(), until.toISOString(), options.block_after_expiry],
      );
      if (existing.rowCount) {
        await client.query("ROLLBACK");
        return fail(res, 409, "Există deja o atribuire suprapusă pentru acest destinatar. Confirmă explicit o atribuire nouă.");
      }
    }
    r = await client.query(
      `INSERT INTO professional_test_assignments(
        version_id,target_type,user_id,group_id,assigned_by,available_from,deadline_at,
        notify_on_assignment,send_reminder,reminder_hours,block_after_expiry,allow_retake,show_in_assigned_tests,request_key,request_fingerprint
      ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [
        id,
        type,
        target,
        group,
        req.user.id,
        from.toISOString(),
        until.toISOString(),
        options.notify_on_assignment,
        options.send_reminder,
        options.reminder_hours,
        options.block_after_expiry,
        options.allow_retake,
        options.show_in_assigned_tests,
        requestKey,
        requestKey ? fingerprint : null,
      ],
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    if (e.code === "23505") return fail(res, 409, "Atribuirea există deja.");
    if (e.code === "23514") return fail(res, 400, "Interval de atribuire invalid.");
    throw e;
  } finally {
    client.release();
  }
    // Atribuirea a fost salvată. Eșecul notificării nu anulează atribuirea.
    try {
      if (options.notify_on_assignment)
        await notifyTestAssignment({
          assignmentId: r.rows[0].id,
          versionId: id,
          testTitle: v.title,
        });
    } catch (notificationError) {
      console.error("TEST ASSIGNMENT NOTIFICATION ERROR:", notificationError);
    }
    const { request_fingerprint, request_key, ...assignment } = r.rows[0];
    res.status(201).json({ assignment });
});
const listAssigned = asyncRoute(async (req, res) => {
  const r = await pool.query(
    `SELECT a.id AS id, a.id AS assignment_id, v.id AS version_id,
      t.id AS test_id, t.title, v.version_number, v.duration_minutes,
      (COALESCE((SELECT at.applied_integrity_policy FROM professional_test_attempts at WHERE at.assignment_id=a.id AND at.user_id_snapshot=$1 AND at.status='IN_PROGRESS' AND at.expires_at>now() LIMIT 1),v.integrity_policy,s.policy) <> 'OFF') AS monitor_tabs,
      COALESCE((SELECT at.applied_integrity_policy FROM professional_test_attempts at WHERE at.assignment_id=a.id AND at.user_id_snapshot=$1 AND at.status='IN_PROGRESS' AND at.expires_at>now() LIMIT 1),v.integrity_policy,s.policy) AS integrity_policy,
      COALESCE((SELECT at.applied_warning_limit FROM professional_test_attempts at WHERE at.assignment_id=a.id AND at.user_id_snapshot=$1 AND at.status='IN_PROGRESS' AND at.expires_at>now() LIMIT 1),CASE WHEN v.integrity_policy IS NULL THEN s.warning_limit ELSE v.tab_warning_limit END) AS tab_warning_limit,
      CASE WHEN v.allow_retake AND a.allow_retake THEN v.max_attempts ELSE 1 END AS max_attempts,
      a.available_from, a.deadline_at AS available_until, a.deadline_at,
      a.assigned_at, a.allow_retake, a.block_after_expiry,
      CASE WHEN a.available_from > now() THEN 'scheduled'
           WHEN a.block_after_expiry AND a.deadline_at <= now() THEN 'expired'
           ELSE 'available' END AS availability_state,
      EXISTS (SELECT 1 FROM professional_test_attempts at
       WHERE at.assignment_id=a.id AND at.user_id_snapshot=$1
         AND at.status='IN_PROGRESS' AND at.expires_at>now()) AS has_active_attempt,
      (SELECT MAX(at.expires_at) FROM professional_test_attempts at
       WHERE at.assignment_id=a.id AND at.user_id_snapshot=$1 AND at.status='IN_PROGRESS') AS active_attempt_expires_at,
      CASE WHEN v.retry_interval_hours > 0 THEN (
        SELECT MAX(CASE WHEN at.status='SUBMITTED' THEN at.submitted_at
          WHEN at.status='EXPIRED' THEN LEAST(at.submitted_at,at.expires_at)
          ELSE at.expires_at END) + v.retry_interval_hours * interval '1 hour'
        FROM professional_test_attempts at WHERE at.assignment_id=a.id AND at.user_id_snapshot=$1
          AND (at.status IN ('SUBMITTED','EXPIRED') OR (at.status='IN_PROGRESS' AND at.expires_at<=now()))
      ) END AS next_attempt_at,
      (SELECT COUNT(*)::int FROM professional_test_attempts at
       WHERE at.assignment_id=a.id AND at.user_id_snapshot=$1) AS attempts_used
     FROM professional_test_assignments a
     JOIN professional_test_versions v ON v.id=a.version_id
     JOIN professional_tests t ON t.id=v.test_id
     CROSS JOIN professional_test_integrity_settings s
     WHERE s.id=1 AND v.status='PUBLISHED' AND t.archived_at IS NULL AND a.revoked_at IS NULL
       AND a.show_in_assigned_tests
       AND (a.target_type='ALL' OR (a.target_type='USER' AND a.user_id=$1)
         OR (a.target_type='GROUP' AND EXISTS(SELECT 1 FROM professional_test_group_members gm
            WHERE gm.group_id=a.group_id AND gm.user_id=$1)))
     ORDER BY t.title, a.assigned_at DESC, a.id DESC LIMIT 200`,
    [req.user.id],
  );
  res.json({ tests: r.rows });
});

const startAttempt = asyncRoute(async (req, res) => {
  const id = integer(req.params.versionId);
  const raw = req.body?.assignment_id ?? req.query?.assignment_id;
  const assignmentId = integer(raw);
  if (!id || (raw != null && !assignmentId)) return fail(res, 400, "ID invalid.");
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const v = await versionAccess(c, id, true);
    if (!v || v.status !== "PUBLISHED" || v.archived_at) {
      await c.query("ROLLBACK");
      return fail(res, 404, "Test indisponibil.");
    }
    await c.query("SELECT pg_advisory_xact_lock($1,$2)", [id % 2147483647, req.user.id]);
    const found = await c.query(
      `SELECT a.* FROM professional_test_assignments a
       WHERE a.version_id=$1 AND a.revoked_at IS NULL
         AND ($3::bigint IS NULL OR a.id=$3)
         AND (a.available_from IS NULL OR a.available_from<=now())
         AND (NOT a.block_after_expiry OR a.deadline_at IS NULL OR a.deadline_at>now())
         AND (a.target_type='ALL' OR (a.target_type='USER' AND a.user_id=$2)
           OR (a.target_type='GROUP' AND EXISTS(SELECT 1 FROM professional_test_group_members gm
              WHERE gm.group_id=a.group_id AND gm.user_id=$2)))
       ORDER BY a.id DESC FOR UPDATE OF a`,
      [id, req.user.id, assignmentId],
    );
    if (!found.rowCount) {
      await c.query("ROLLBACK");
      return fail(res, 403, "Atribuirea nu este disponibilă pentru tine.");
    }
    if (!assignmentId && found.rowCount !== 1) {
      await c.query("ROLLBACK");
      return fail(res, 409, "Selectează atribuirea concretă a testului.");
    }
    const assignment = found.rows[0];
    const confirmedPolicy = req.body?.confirmed_integrity_policy;
    const confirmedLimit = req.body?.confirmed_warning_limit;
    const confirmMatches = (policy,limit) => confirmedPolicy === undefined || (confirmedPolicy === policy && (policy !== "WARNING" || confirmedLimit === limit));
    const active = await c.query(
      `SELECT * FROM professional_test_attempts
       WHERE assignment_id=$1 AND user_id_snapshot=$2 AND status='IN_PROGRESS' FOR UPDATE`,
      [assignment.id, req.user.id],
    );
    if (active.rowCount) {
      if (new Date(active.rows[0].expires_at) > new Date()) {
        if (!confirmMatches(active.rows[0].applied_integrity_policy,active.rows[0].applied_warning_limit)) {
          await c.query("ROLLBACK");
          return res.status(409).json({code:"INTEGRITY_POLICY_CHANGED",message:"Regula de integritate diferă. Consultă din nou instrucțiunile."});
        }
        await c.query("COMMIT");
        return res.json({
          attempt: { id: active.rows[0].id, status: active.rows[0].status },
          resumed: true,
        });
      }
      await finalize(c, active.rows[0], "EXPIRED");
    }
    const count = await c.query(
      `SELECT COUNT(*)::int AS n, COALESCE(MAX(attempt_number),0)::int AS last
       FROM professional_test_attempts WHERE assignment_id=$1 AND user_id_snapshot=$2`,
      [assignment.id, req.user.id],
    );
    if (count.rows[0].n > 0 && (v.allow_retake === false || !assignment.allow_retake)) {
      await c.query("COMMIT");
      return fail(res, 409, "Reluarea acestei atribuiri nu este permisă.");
    }
    if (count.rows[0].n >= v.max_attempts) {
      await c.query("COMMIT");
      return fail(res, 409, "Numărul maxim de încercări pentru această atribuire a fost atins.");
    }
    if (count.rows[0].n > 0 && v.retry_interval_hours > 0) {
      const wait = await c.query(
        `SELECT MAX(CASE WHEN status='EXPIRED' THEN LEAST(submitted_at, expires_at) ELSE submitted_at END)
          + ($3::int * interval '1 hour') AS next_attempt_at,
          MAX(CASE WHEN status='EXPIRED' THEN LEAST(submitted_at, expires_at) ELSE submitted_at END)
          + ($3::int * interval '1 hour') > clock_timestamp() AS blocked
         FROM professional_test_attempts WHERE assignment_id=$1 AND user_id_snapshot=$2
           AND status IN ('SUBMITTED','EXPIRED')`,
        [assignment.id, req.user.id, v.retry_interval_hours],
      );
      if (wait.rows[0].blocked) {
        await c.query("COMMIT");
        const next = wait.rows[0].next_attempt_at;
        return res.status(409).json({
          message: `Poți relua testul după ${new Date(next).toLocaleString("ro-RO", { timeZone: "Europe/Chisinau" })}.`,
          next_attempt_at: next,
        });
      }
    }
    let selectedIds = null;
    const dynamicRules=await c.query('SELECT rule_no,quota FROM pt6_rules WHERE version_id=$1 ORDER BY rule_no',[id]);
    if(dynamicRules.rowCount){selectedIds=[];for(const rule of dynamicRules.rows){const sample=await c.query('SELECT question_id AS id FROM pt6_rule_questions WHERE version_id=$1 AND rule_no=$2 ORDER BY random() LIMIT $3',[id,rule.rule_no,rule.quota]);if(sample.rowCount!==Number(rule.quota)){await c.query('ROLLBACK');return fail(res,409,'Banca dinamică este insuficientă.');}selectedIds.push(...sample.rows.map(q=>q.id));}}
    else if (Number(v.question_limit) > 0) {
      const sample = await c.query(
        "SELECT id FROM professional_test_questions WHERE version_id=$1 ORDER BY random() LIMIT $2",
        [id, v.question_limit],
      );
      if (sample.rowCount !== Number(v.question_limit)) {
        await c.query("ROLLBACK");
        return fail(res, 409, "Banca de întrebări este insuficientă.");
      }
      selectedIds = sample.rows.map((q) => q.id);
    }
    const integrity = await effectiveIntegrity(c,v);
    if (!confirmMatches(integrity.policy,integrity.warning_limit)) {
      await c.query("COMMIT");
      return res.status(409).json({code:"INTEGRITY_POLICY_CHANGED",message:"Regula de integritate s-a modificat. Consultă din nou instrucțiunile."});
    }
    const r = await c.query(
      `INSERT INTO professional_test_attempts
       (version_id,assignment_id,user_id,user_id_snapshot,user_name_snapshot,attempt_number,expires_at,selected_question_ids,applied_integrity_policy,applied_warning_limit)
       VALUES($1,$2,$3,$3,$4,$5,LEAST(now()+($6::int * interval '1 minute'),
        COALESCE($7::timestamptz,'infinity'::timestamptz)), $8::bigint[], $9, $10) RETURNING *`,
      [
        id,
        assignment.id,
        req.user.id,
        req.user.fullName || req.user.username,
        count.rows[0].last + 1,
        v.duration_minutes,
        assignment.block_after_expiry ? assignment.deadline_at : null,
        selectedIds,
        integrity.policy,
        integrity.warning_limit,
      ],
    );
    await c.query("COMMIT");
    return res
      .status(201)
      .json({ attempt: { id: r.rows[0].id, status: r.rows[0].status }, resumed: false });
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
});

function scoreQuestion(q, correct, selected, mode) {
  const points = Number(q.points);
  const good = correct.length === selected.length && correct.every((x) => selected.includes(x));
  if (good) return points;
  if (
    q.question_type !== "MULTIPLE_CHOICE" ||
    !["partial", "penalized"].includes(mode) ||
    !correct.length
  )
    return 0;
  const hits = selected.filter((x) => correct.includes(x)).length;
  const misses = selected.length - hits;
  const fraction =
    mode === "partial"
      ? misses
        ? 0
        : hits / correct.length
      : Math.max(0, (hits - misses) / correct.length);
  return Math.min(points, Math.round(points * fraction * 100) / 100);
}
async function navigationModeFor(client, a) {
  const r = await client.query(
    "SELECT navigation_mode FROM professional_test_versions WHERE id=$1",
    [a.version_id],
  );
  if (!r.rowCount) throw new Error("Versiunea testului nu există.");
  return r.rows[0].navigation_mode;
}
function visibleQuestions(questions, index, mode) {
  return mode === "sequential"
    ? questions.map((q, i) => (i <= index ? q : { id: q.id }))
    : questions;
}
async function finalize(c, a, status, reason = status === "EXPIRED" ? "TIME" : "MANUAL") {
  const v = await c.query(
    `SELECT passing_percentage, max_grade, grading_mode, rounding_mode, scoring_mode, notify_result FROM professional_test_versions WHERE id=$1`,
    [a.version_id],
  );
  if (!v.rowCount) throw new Error("Versiunea testului nu există.");
  const qs = await c.query(
    "SELECT id,points,question_type,interactive_config FROM professional_test_questions WHERE version_id=$1 AND ($2::bigint[] IS NULL OR id=ANY($2::bigint[]))",
    [a.version_id, a.selected_question_ids ?? null],
  );
  if (
    a.selected_question_ids != null &&
    (!qs.rowCount || qs.rowCount !== a.selected_question_ids.length)
  )
    throw new Error("Selecția întrebărilor este inconsistentă.");
  const total = qs.rows.reduce((s, q) => s + Number(q.points), 0);
  // Read the options and saved answers in two set-based queries, not per question.
  // All reads and writes stay in the existing transaction with the attempt row locked.
  const qids = qs.rows.map(q => q.id);
  const opts = await c.query(
    "SELECT id,question_id,is_correct,correct_rank FROM professional_test_options WHERE question_id=ANY($1::bigint[])", [qids]);
  const ans = await c.query(
    "SELECT id,question_id,selected_option_ids,answer_data FROM professional_test_attempt_answers WHERE attempt_id=$1 AND question_id=ANY($2::bigint[])", [a.id,qids]);
  const byQuestion = new Map();
  for (const o of opts.rows) {
    const key=String(o.question_id);
    if (!byQuestion.has(key)) byQuestion.set(key,[]);
    byQuestion.get(key).push(o);
  }
  const answers = new Map(ans.rows.map(row => [String(row.question_id),row]));
  const updates = [];
  let earned = 0;
  let manualPending = false;
  for (const q of qs.rows) {
    const answer=answers.get(String(q.id));
    if (interactive.advanced(q.question_type)) {
      const score=interactive.evaluate(q.question_type,q.interactive_config,answer?.answer_data??null,q.points);
      manualPending ||= score.pending;
      earned += score.points ?? 0;
      if (answer) updates.push({id:String(answer.id),is_correct:score.good,awarded_points:score.points});
      continue;
    }
    const options=byQuestion.get(String(q.id)) || [];
    const ordering=q.question_type === "ORDERING";
    const correct=ordering ? [...options].sort((x,y)=>x.correct_rank-y.correct_rank).map(x=>String(x.id)) : options.filter(x=>x.is_correct).map(x=>String(x.id)).sort();
    const selected=(answer?.selected_option_ids || []).map(String);
    if (!ordering) selected.sort();
    const good=correct.length === selected.length && correct.every((x,i)=>x === selected[i]);
    const pts=ordering ? (good ? Number(q.points) : 0) : scoreQuestion(q,correct,selected,v.rows[0].scoring_mode);
    earned += pts;
    if (answer) updates.push({id:String(answer.id),is_correct:good,awarded_points:pts});
  }
  if (updates.length) {
    const updated=await c.query(`UPDATE professional_test_attempt_answers a
      SET is_correct=p.is_correct,awarded_points=p.awarded_points
      FROM jsonb_to_recordset($2::jsonb) AS p(id bigint,is_correct boolean,awarded_points numeric)
      WHERE a.attempt_id=$1 AND a.id=p.id`,[a.id,JSON.stringify(updates)]);
    if (updated.rowCount !== updates.length) throw new Error("Actualizarea răspunsurilor este inconsistentă.");
  }
  const settings = v.rows[0];
  const {pct,grade,passed}=calculateGrade(earned,total,settings);
  const r = await c.query(
    `UPDATE professional_test_attempts SET status=$2,submitted_at=CASE WHEN $8='TIME' THEN LEAST(expires_at,now()) ELSE now() END,earned_points=$3,total_points=$4,percentage=$5,grade=$6,passed=$7,completion_reason=$8,manual_pending=$9 WHERE id=$1 RETURNING *`,
    [a.id, status, manualPending?null:earned, total, manualPending?null:pct, manualPending?null:grade, manualPending?null:passed, reason,manualPending],
  );
  if(!manualPending) await queueFinalResult(c,a,settings);
  return r.rows[0];
}
function calculateGrade(earned,total,settings) {
  const pct = total ? Math.round((earned / total) * 10000) / 100 : 0;
  // Procentul rămâne independent de modul de afișare a notei.
  // Scara de notare pornește de la 1 și ajunge la max_grade la 100%.
  const maxGrade = Number(settings.max_grade);
  if (!Number.isFinite(maxGrade) || maxGrade < 1 || maxGrade > 100) {
    throw new Error("Nota maximă configurată este invalidă.");
  }
  const decimals = {
    integer: 0,
    "one-decimal": 1,
    "two-decimals": 2,
  }[settings.rounding_mode];
  if (decimals === undefined) throw new Error("Regula de rotunjire este invalidă.");
  // grading_mode determină prezentarea notei/procentului în interfață;
  // ambele valori sunt stocate pentru rapoarte și audit.
  const factor = 10 ** decimals;
  const rawGrade = 1 + ((maxGrade - 1) * earned) / (total || 1);
  const grade = Math.round((rawGrade + Number.EPSILON) * factor) / factor;
  return {pct,grade,passed:pct>=Number(settings.passing_percentage)};
}
async function queueFinalResult(c,a,settings) {
  // Finalizarea este serializată prin blocarea încercării. Notificarea nu dezvăluie nota.
  if (settings.notify_result && a.user_id != null) {
    const link = `/testare/incercari/${encodeURIComponent(a.id)}/rezultat`;
    await c.query("SAVEPOINT result_notification");
    try {
      await c.query(
        `INSERT INTO notifications(user_id,title,message,type,link) VALUES($1,$2,$3,'test',$4)`,
        [
          a.user_id,
          "Test profesional finalizat",
          "Încercarea a fost finalizată. Consultă secțiunea Rezultatele mele, conform regulilor testului.",
          link,
        ],
      );
      await c.query(
        `INSERT INTO professional_test_result_deliveries(attempt_id)
         SELECT $1 FROM users WHERE id=$2 AND is_active=true
           AND email_notifications=true AND email IS NOT NULL AND btrim(email)<>''
         ON CONFLICT DO NOTHING`,
        [a.id, a.user_id],
      );
      await c.query("RELEASE SAVEPOINT result_notification");
    } catch (error) {
      await c.query("ROLLBACK TO SAVEPOINT result_notification");
      await c.query("RELEASE SAVEPOINT result_notification");
      console.error("RESULT NOTIFICATION ERROR:", error.code);
    }
  }
}
// Finalizează atomic o încercare expirată, inclusiv dacă browserul a fost închis.
// Blocarea rândului împiedică evaluarea dublă la cereri concurente.
async function finalizeExpiredAttempt(attemptId, userId, pageToken = null) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query(
      `SELECT * FROM professional_test_attempts
       WHERE id=$1 AND user_id_snapshot=$2 FOR UPDATE`,
      [attemptId, userId],
    );
    if (!found.rowCount) {
      await client.query("COMMIT");
      return null;
    }
    const attempt = found.rows[0];
    if (attempt.status === "IN_PROGRESS" && new Date(attempt.expires_at).getTime() <= Date.now()) {
      const finished = await finalize(client, attempt, "EXPIRED");
      await client.query("COMMIT");
      return finished;
    }
    if (attempt.status === "IN_PROGRESS" && pageToken !== null) {
      if (attemptPolicy(attempt) === "AUTO_FINISH") {
        if (attempt.integrity_page_token && attempt.integrity_page_token !== pageToken) {
          await recordIntegrityEvent(client, attempt, pageToken, "PAGE_REOPENED");
          const finished = await finalize(client, attempt, "SUBMITTED", "TAB_EXIT");
          await client.query("COMMIT");
          return finished;
        }
        if (!attempt.integrity_page_token) {
          await client.query(
            "UPDATE professional_test_attempts SET integrity_page_token=$2 WHERE id=$1",
            [attempt.id, pageToken],
          );
        }
      }
    }
    await client.query("COMMIT");
    return attempt;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
// Sarcină internă, apelată numai de cron sau de operatorul backendului.
// Fiecare încercare are propria tranzacție; cererile concurente sunt omise.
async function processExpiredTestAttempts({ limit = 10 } = {}) {
  const size = Math.min(100, Math.max(1, Math.trunc(Number(limit) || 10)));
  const candidates = await pool.query(
    `SELECT id FROM professional_test_attempts
     WHERE status='IN_PROGRESS' AND expires_at <= now()
     ORDER BY expires_at, id LIMIT $1`,
    [size],
  );
  const stats = { checked: candidates.rowCount, finalized: 0, skipped: 0, failed: 0 };
  for (const candidate of candidates.rows) {
    let client;
    try {
      client = await pool.connect();
      await client.query("BEGIN");
      const locked = await client.query(
        `SELECT * FROM professional_test_attempts
         WHERE id=$1 AND status='IN_PROGRESS' AND expires_at <= now()
         FOR UPDATE SKIP LOCKED`,
        [candidate.id],
      );
      if (!locked.rowCount) {
        await client.query("COMMIT");
        stats.skipped++;
        continue;
      }
      await finalize(client, locked.rows[0], "EXPIRED", "TIME");
      await client.query("COMMIT");
      stats.finalized++;
    } catch (error) {
      if (client) {
        try { await client.query("ROLLBACK"); }
        catch (rollbackError) {
          client.release(rollbackError);
          client = null;
        }
      }
      stats.failed++;
      console.error("EXPIRED TEST ATTEMPT ERROR:", candidate.id, error.code || error.name);
    } finally {
      if (client) client.release();
    }
  }
  return stats;
}

const attemptData = asyncRoute(async (req, res) => {
  const id = integer(req.params.attemptId);
  if (!id) return fail(res, 400, "ID invalid.");
  const pageToken = String(req.query.page_token || "");
  if (pageToken && !/^[a-zA-Z0-9-]{16,80}$/.test(pageToken))
    return fail(res, 400, "Sesiune invalidă.");
  const a = await finalizeExpiredAttempt(id, req.user.id, pageToken || null);
  if (!a) return fail(res, 404, "Încercare inexistentă.");
  if (a.status !== "IN_PROGRESS") {
    return res.json({
      attempt: { id: a.id, status: a.status },
      questions: [],
      answers: [],
    });
  }
  const questions = await orderedAttemptQuestions(pool, a);
  const saved = await pool.query(
    "SELECT question_id,selected_option_ids,answer_data FROM professional_test_attempt_answers WHERE attempt_id=$1",
    [id],
  );
  const navigation_mode = await navigationModeFor(pool, a);
  a.tab_event_count = (
    await pool.query(
      "SELECT COUNT(*)::int AS count FROM professional_test_integrity_events WHERE attempt_id=$1",
      [id],
    )
  ).rows[0].count;
  const security = (
    await pool.query(
      "SELECT monitor_tabs, tab_warning_limit, idle_warning_minutes, idle_auto_finish FROM professional_test_versions WHERE id=$1",
      [a.version_id],
    )
  ).rows[0];
  if (attemptPolicy(a) === "AUTO_FINISH" && !pageToken)
    return fail(res, 400, "Actualizează aplicația pentru testarea monitorizată.");
  delete a.integrity_page_token;
  res.json({
    attempt: { ...a, ...security, monitor_tabs: attemptPolicy(a) !== "OFF", integrity_policy: attemptPolicy(a), tab_warning_limit: a.applied_warning_limit, navigation_mode },
    questions: visibleQuestions(questions, a.current_question_index, navigation_mode),
    answers: saved.rows,
  });
});
const saveAnswer = asyncRoute(async (req, res) => {
  const id = integer(req.params.attemptId),
    qid = integer(req.body.question_id),
    ids = req.body.selected_option_ids;
  const advancing = req.body.action === "advance";
  const tabEvent = req.body.action === "tab_hidden";
  const idlePoll = req.body.action === "idle_poll";
  if (idlePoll && typeof req.body.active !== "boolean")
    return fail(res, 400, "Activitate invalidă.");
  const eventKind = req.body.event_kind ?? "PAGE_HIDDEN";
  if (tabEvent && (!/^[a-zA-Z0-9-]{16,80}$/.test(String(req.body.event_id || "")) || !EVENT_KINDS.has(eventKind)))
    return fail(res, 400, "Eveniment invalid.");
  if (
    !id ||
    (!tabEvent && !idlePoll && !qid) ||
    (!tabEvent &&
      !idlePoll &&
      !advancing &&
      (!Array.isArray(ids) ||
        ids.length > 12 ||
        ids.some((x) => !integer(x)) ||
        new Set(ids.map(String)).size !== ids.length))
  )
    return fail(res, 400, "Răspuns invalid.");
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const r = await c.query(
      "SELECT * FROM professional_test_attempts WHERE id=$1 AND user_id_snapshot=$2 FOR UPDATE",
      [id, req.user.id],
    );
    if (!r.rowCount) {
      await c.query("ROLLBACK");
      return fail(res, 404, "Încercare inexistentă.");
    }
    const a = r.rows[0];
    if (a.status !== "IN_PROGRESS") {
      await c.query("COMMIT");
      return fail(res, 409, "Încercarea este deja încheiată.");
    }
    if (new Date(a.expires_at) <= new Date()) {
      await finalize(c, a, "EXPIRED");
      await c.query("COMMIT");
      return fail(res, 409, "Timpul a expirat. Încercarea a fost finalizată automat.");
    }
    if (attemptPolicy(a) === "AUTO_FINISH" && a.integrity_page_token && req.body.page_token !== a.integrity_page_token) {
      await c.query("ROLLBACK");
      return fail(res, 409, "Sesiunea de testare nu mai este validă.");
    }
    if (idlePoll) {
      const config = (
        await c.query(
          "SELECT idle_auto_finish,idle_warning_minutes,clock_timestamp() AS server_now FROM professional_test_versions WHERE id=$1",
          [a.version_id],
        )
      ).rows[0];
      if (!config.idle_auto_finish || !config.idle_warning_minutes) {
        await c.query("COMMIT");
        return res.json({ enabled: false });
      }
      const now = new Date(config.server_now).getTime();
      const lastPoll = a.idle_last_poll_at ? new Date(a.idle_last_poll_at).getTime() : 0;
      // Lipsa semnalului (rețea, filă ascunsă, browser suspendat) nu este inactivitate confirmată.
      const last =
        req.body.active || !lastPoll || now - lastPoll > 25000 || !a.idle_last_activity_at
          ? now
          : new Date(a.idle_last_activity_at).getTime();
      const left = Math.max(
        0,
        Math.ceil((last + Number(config.idle_warning_minutes) * 60000 - now) / 1000),
      );
      if (!left) {
        await finalize(c, a, "SUBMITTED", "IDLE");
        await c.query("COMMIT");
        return res.json({ enabled: true, finished: true, remaining: 0 });
      }
      await c.query(
        "UPDATE professional_test_attempts SET idle_last_poll_at=$2,idle_last_activity_at=$3 WHERE id=$1",
        [id, new Date(now), new Date(last)],
      );
      await c.query("COMMIT");
      return res.json({ enabled: true, remaining: left });
    }
    if (tabEvent) {
      const policy = attemptPolicy(a);
      if (policy === "OFF") {
        await c.query("COMMIT");
        return res.json({ monitored: false, finished: false });
      }
      const {count,finish} = await recordIntegrityEvent(c,a,req.body.event_id,eventKind);
      const finished = finish ? await finalize(c,a,"SUBMITTED","TAB_EXIT") : null;
      await c.query("COMMIT");
      return res.json({monitored:true,finished:finish,integrity_policy:policy,completion_reason:finished?.completion_reason ?? null,tab_event_count:count,tab_warning_limit:a.applied_warning_limit});
    }
    const mode = await navigationModeFor(c, a);
    if (mode === "sequential" || advancing) {
      const ordered = await orderedAttemptQuestions(c, a);
      const index = a.current_question_index;
      if (mode !== "sequential" || String(ordered[index]?.id) !== String(qid)) {
        await c.query("ROLLBACK");
        return fail(res, 409, "Poziția întrebării nu mai este disponibilă. Reîncarcă testul.");
      }
      if (advancing) {
        if (index >= ordered.length - 1) {
          await c.query("ROLLBACK");
          return fail(res, 400, "Ai ajuns la ultima întrebare.");
        }
        await c.query(
          "UPDATE professional_test_attempts SET current_question_index=$2,idle_last_activity_at=clock_timestamp() WHERE id=$1",
          [id, index + 1],
        );
        await c.query("COMMIT");
        return res.json({
          current_question_index: index + 1,
          questions: visibleQuestions(ordered, index + 1, mode),
        });
      }
    }
    const q = await c.query(
      "SELECT id,question_type,interactive_config FROM professional_test_questions WHERE id=$1 AND version_id=$2 AND ($3::bigint[] IS NULL OR id=ANY($3::bigint[]))",
      [qid, a.version_id, a.selected_question_ids ?? null],
    );
    if (!q.rowCount) {
      await c.query("ROLLBACK");
      return fail(res, 400, "Întrebare invalidă.");
    }
    const question=q.rows[0];
    const structured=interactive.advanced(question.question_type);
    const answerData=req.body.answer_data ?? null;
    if((structured && (ids.length!==0 || !interactive.validateAnswer(question.question_type,question.interactive_config,answerData))) || (!structured && answerData!==null)) {
      await c.query("ROLLBACK");return fail(res,400,"Răspuns interactiv invalid.");
    }
    if (!["MULTIPLE_CHOICE", "ORDERING"].includes(q.rows[0].question_type) && ids.length > 1) {
      await c.query("ROLLBACK");
      return fail(res, 400, "Este permis un singur răspuns.");
    }
    const opts = await c.query("SELECT id FROM professional_test_options WHERE question_id=$1", [
      qid,
    ]);
    const allowed = new Set(opts.rows.map((x) => String(x.id)));
    if (ids.some((x) => !allowed.has(String(x)))) {
      await c.query("ROLLBACK");
      return fail(res, 400, "Opțiune invalidă.");
    }
    await c.query(
      `INSERT INTO professional_test_attempt_answers(attempt_id,version_id,question_id,selected_option_ids,answer_data) VALUES($1,$2,$3,$4::bigint[],$5::jsonb) ON CONFLICT(attempt_id,question_id) DO UPDATE SET selected_option_ids=EXCLUDED.selected_option_ids,answer_data=EXCLUDED.answer_data,saved_at=now()`,
      [id, a.version_id, qid, ids, answerData===null?null:JSON.stringify(interactive.canonicalAnswer(question.question_type,answerData))],
    );
    await c.query(
      "UPDATE professional_test_attempts SET idle_last_activity_at=clock_timestamp() WHERE id=$1",
      [id],
    );
    await c.query("COMMIT");
    res.json({ saved: true });
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
});
const submit = asyncRoute(async (req, res) => {
  const id = integer(req.params.attemptId);
  if (!id) return fail(res, 400, "ID invalid.");
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const r = await c.query(
      "SELECT * FROM professional_test_attempts WHERE id=$1 AND user_id_snapshot=$2 FOR UPDATE",
      [id, req.user.id],
    );
    if (!r.rowCount) {
      await c.query("ROLLBACK");
      return fail(res, 404, "Încercare inexistentă.");
    }
    const a = r.rows[0];
    if (a.status !== "IN_PROGRESS") {
      await c.query("COMMIT");
      return res.json({ attempt: { id: a.id, status: a.status } });
    }
    if (new Date(a.expires_at) > new Date() && (await navigationModeFor(c, a)) === "sequential") {
      const ordered = await orderedAttemptQuestions(c, a);
      if (a.current_question_index !== ordered.length - 1) {
        await c.query("ROLLBACK");
        return fail(res, 400, "Parcurge toate întrebările înainte de finalizare.");
      }
    }
    const finished = await finalize(
      c,
      a,
      new Date(a.expires_at) <= new Date() ? "EXPIRED" : "SUBMITTED",
    );
    await c.query("COMMIT");
    res.json({ attempt: { id: finished.id, status: finished.status } });
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
});
// Revizuirea unei încercări finalizate. Nu expune răspunsurile corecte înainte de termen.
const attemptReview = asyncRoute(async (req, res) => {
  const id = integer(req.params.attemptId);
  if (!id) return fail(res, 400, "ID invalid.");
  await finalizeExpiredAttempt(id, req.user.id);
  const found = await pool.query(
    `SELECT a.*,v.reveal_answers,COALESCE(pa.deadline_at,v.available_until) AS available_until,v.show_grade,v.grading_mode,
            v.show_explanations,t.title
     FROM professional_test_attempts a
     JOIN professional_test_versions v ON v.id=a.version_id
     JOIN professional_tests t ON t.id=v.test_id
     LEFT JOIN professional_test_assignments pa ON pa.id=a.assignment_id
     WHERE a.id=$1 AND a.user_id_snapshot=$2`,
    [id, req.user.id],
  );
  if (!found.rowCount) return fail(res, 404, "Încercare inexistentă.");
  const a = found.rows[0];
  if (a.status === "IN_PROGRESS") return fail(res, 409, "Testul nu este finalizat.");

  const reveal = !a.manual_pending && (
    a.reveal_answers === "AFTER_SUBMISSION" ||
    (a.reveal_answers === "MANUAL" && a.answers_authorized_at != null) ||
    (a.reveal_answers === "AFTER_DEADLINE" &&
      a.available_until &&
      new Date(a.available_until).getTime() <= Date.now()));
  // MANUAL requires explicit authorization per attempt.
  const questions = await attemptQuestionList(pool, a, reveal);
  // Explicațiile nu sunt afișate dacă setarea este dezactivată, chiar după dezvăluire.
  if (!a.show_explanations || !reveal) {
    for (const question of questions) {
      delete question.explanation;
      delete question.legal_reference;
    }
  }
  const saved = await pool.query(
    `SELECT question_id,selected_option_ids,is_correct,awarded_points,answer_data,manual_feedback,manual_evaluated_at
     FROM professional_test_attempt_answers WHERE attempt_id=$1`,
    [id],
  );
  const byQuestion = new Map(saved.rows.map((x) => [String(x.question_id), x]));
  const items = questions.map((q) => {
    const answer = byQuestion.get(String(q.id));
    const item = {
      ...q,
      selected_option_ids: (answer?.selected_option_ids || []).map(String),
      is_correct: answer?.is_correct === true,
      awarded_points: Number(answer?.awarded_points || 0),
      answered: Boolean(answer?.selected_option_ids?.length || answer?.answer_data != null),
      answer_data: answer?.answer_data ?? null,
      manual_feedback: reveal && a.show_explanations ? (answer?.manual_feedback ?? null) : null,
      manual_evaluated_at: reveal ? (answer?.manual_evaluated_at ?? null) : null,
    };
    if (reveal) item.is_partial = item.answered && !item.is_correct && item.awarded_points > 0;
    if (!a.show_grade || a.grading_mode === "grade") delete item.awarded_points;
    // Înainte de dezvăluire nu furnizăm nici indicatorul de corectitudine per întrebare.
    if (!reveal) {
      delete item.is_correct;
      delete item.awarded_points;
    }
    return item;
  });
  const durationSeconds =
    a.started_at && a.submitted_at
      ? Math.max(0, Math.floor((new Date(a.submitted_at) - new Date(a.started_at)) / 1000))
      : null;
  res.json({
    attempt: {
      id: a.id,
      version_id: a.version_id,
      assignment_id: a.assignment_id,
      attempt_number: a.attempt_number,
      status: a.status,
      completion_reason: a.completion_reason,
      started_at: a.started_at,
      submitted_at: a.submitted_at,
      percentage: a.show_grade && a.grading_mode !== "grade" ? a.percentage : null,
      grade: a.show_grade && a.grading_mode !== "percent" ? a.grade : null,
      show_grade: a.show_grade,
      grading_mode: a.grading_mode,
      passed: a.passed,
      manual_pending: a.manual_pending,
      earned_points: a.show_grade && a.grading_mode !== "grade" ? a.earned_points : null,
      total_points: a.show_grade && a.grading_mode !== "grade" ? a.total_points : null,
      duration_seconds: durationSeconds,
      title: a.title,
    },
    reveal_answers: reveal,
    awaiting_answer_authorization: a.reveal_answers === "MANUAL" && !a.answers_authorized_at,
    questions: items,
  });
});

const myResults = asyncRoute(async (req, res) => {
  const r = await pool.query(
    `SELECT a.id,a.version_id,a.assignment_id,a.attempt_number,a.status,a.started_at,a.submitted_at,CASE WHEN a.submitted_at IS NOT NULL THEN GREATEST(0,FLOOR(EXTRACT(EPOCH FROM (a.submitted_at-a.started_at))))::int ELSE NULL END AS duration_seconds,CASE WHEN v.show_grade AND v.grading_mode <> 'grade' THEN a.percentage END AS percentage,CASE WHEN v.show_grade AND v.grading_mode <> 'percent' THEN a.grade END AS grade,v.show_grade,v.grading_mode,CASE WHEN v.show_grade AND v.grading_mode <> 'percent' THEN v.max_grade END AS max_grade,a.passed,a.manual_pending,t.title FROM professional_test_attempts a JOIN professional_test_versions v ON v.id=a.version_id JOIN professional_tests t ON t.id=v.test_id WHERE a.user_id_snapshot=$1 ORDER BY a.started_at DESC LIMIT 100`,
    [req.user.id],
  );
  res.json({ results: r.rows });
});
const listVersionAssignments = asyncRoute(async (req, res) => {
  const id = integer(req.params.versionId);
  if (!id) return fail(res, 400, "ID invalid.");
  const v = await versionAccess(pool, id);
  if (!v)
  return fail(res, 404, "Versiune inexistentă.");
  if (!canManage(req, v)) return fail(res, 403, "Acces interzis.");
  // Se expandează destinatarii USER, GROUP și ALL; nu se dezvăluie răspunsuri.
  const r = await pool.query(
    `
    SELECT a.id AS assignment_id, a.version_id, t.title AS test_title,
           u.id AS user_id, u.full_name, u.username,
           a.target_type, a.group_id, g.name AS group_name,
           a.available_from, a.deadline_at, a.assigned_at AS assigned_at,
           CASE WHEN a.target_type = 'USER' THEN 'Atribuire individuală'
                WHEN a.target_type = 'GROUP' THEN 'Atribuire prin grup'
                ELSE 'Atribuire generală' END AS target_label,
           CASE WHEN last_attempt.status IN ('SUBMITTED', 'EXPIRED') THEN 'FINISHED'
                WHEN last_attempt.status = 'IN_PROGRESS' AND last_attempt.expires_at <= now() THEN 'FINISHED'
                WHEN last_attempt.status = 'IN_PROGRESS' THEN 'IN_PROGRESS'
                WHEN a.available_from > now() THEN 'SCHEDULED'
                ELSE 'NOT_STARTED' END AS progress_status
    FROM professional_test_assignments a
    JOIN professional_test_versions v ON v.id = a.version_id
    JOIN professional_tests t ON t.id = v.test_id
    LEFT JOIN professional_test_groups g ON g.id = a.group_id
    JOIN users u ON u.is_active = true AND (
      (a.target_type = 'USER' AND u.id = a.user_id)
      OR (a.target_type = 'ALL')
      OR (a.target_type = 'GROUP' AND EXISTS (
        SELECT 1 FROM professional_test_group_members gm
        WHERE gm.group_id = a.group_id AND gm.user_id = u.id
      ))
    )
    LEFT JOIN LATERAL (
      SELECT at.id, at.submitted_at, at.status, at.expires_at
      FROM professional_test_attempts at
      WHERE at.assignment_id = a.id AND at.user_id_snapshot = u.id
      ORDER BY at.started_at DESC, at.id DESC LIMIT 1
    ) last_attempt ON true
    WHERE a.version_id = $1 AND a.revoked_at IS NULL
    ORDER BY a.id DESC, u.full_name, u.id
    LIMIT 2000
  `,
    [id],
  );
  return res.json({ assignments: r.rows });
});

// Administratorul poate finaliza o lucrare expirată înainte de revizuire.
// Autorizarea este verificată înainte de orice modificare.
async function finalizeExpiredForManager(attemptId, req) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `SELECT a.*, t.created_by, t.archived_at
       FROM professional_test_attempts a
       JOIN professional_test_versions v ON v.id = a.version_id
       JOIN professional_tests t ON t.id = v.test_id
       WHERE a.id = $1 FOR UPDATE OF a`,
      [attemptId],
    );
    const attempt = result.rows[0];
    if (!attempt || !canManage(req, attempt)) {
      await client.query("ROLLBACK");
      return false;
    }
    if (attempt.status === "IN_PROGRESS" && new Date(attempt.expires_at).getTime() <= Date.now()) {
      await finalize(client, attempt, "EXPIRED");
    }
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// Revizuire managerială: numai ADMIN sau editorul care a creat testul.
// Nu permite consultarea răspunsurilor unei încercări încă active.
const managerAttemptReview = asyncRoute(async (req, res) => {
  const id = integer(req.params.attemptId);
  if (!id) return fail(res, 400, "ID invalid.");
  const authorized = await finalizeExpiredForManager(id, req);
  if (!authorized) return fail(res, 404, "Lucrarea nu există sau accesul este interzis.");
  const result = await pool.query(
    `SELECT a.*, v.reveal_answers, t.title, t.created_by, t.archived_at, (COALESCE(a.applied_integrity_policy,CASE WHEN v.monitor_tabs THEN 'AUTO_FINISH' ELSE 'OFF' END) <> 'OFF') AS monitor_tabs, COALESCE(a.applied_warning_limit,v.tab_warning_limit) AS tab_warning_limit, a.applied_integrity_policy AS integrity_policy
     FROM professional_test_attempts a
     JOIN professional_test_versions v ON v.id=a.version_id
     JOIN professional_tests t ON t.id=v.test_id
     WHERE a.id=$1`,
    [id],
  );
  const a = result.rows[0];
  if (!a)
  return fail(res, 404, "Lucrarea nu există.");
  if (!canManage(req, a)) return fail(res, 403, "Nu ai permisiunea de a consulta această lucrare.");
  if (a.status === "IN_PROGRESS") return fail(res, 409, "Lucrarea este încă în desfășurare.");
  const questions = await attemptQuestionList(pool, a, true);
  const saved = await pool.query(
    `SELECT question_id, selected_option_ids, is_correct, awarded_points,answer_data,manual_feedback,manual_evaluated_at,manual_evaluated_by
     FROM professional_test_attempt_answers WHERE attempt_id=$1`,
    [id],
  );
  const answers = new Map(saved.rows.map((row) => [String(row.question_id), row]));
  res.json({
    attempt: {
      id: a.id,
      version_id: a.version_id,
      attempt_number: a.attempt_number,
      user_name_snapshot: a.user_name_snapshot,
      integrity_policy: a.integrity_policy,
      integrity_events: await integrityEvents(pool,id),
      monitor_tabs: a.monitor_tabs,
      tab_warning_limit: a.tab_warning_limit,
      tab_event_times: (
        await pool.query(
          "SELECT created_at FROM professional_test_integrity_events WHERE attempt_id=$1 ORDER BY created_at DESC LIMIT 100",
          [id],
        )
      ).rows.map((e) => e.created_at),
      tab_event_count: (
        await pool.query(
          "SELECT COUNT(*)::int AS count FROM professional_test_integrity_events WHERE attempt_id=$1",
          [id],
        )
      ).rows[0].count,
      status: a.status,
      completion_reason: a.completion_reason,
      started_at: a.started_at,
      submitted_at: a.submitted_at,
      percentage: a.percentage,
      grade: a.grade,
      passed: a.passed,
      manual_pending: a.manual_pending,
      reveal_policy: a.reveal_answers,
      answers_authorized_at: a.answers_authorized_at,
      answers_authorized_by: a.answers_authorized_by,
      earned_points: a.earned_points,
      total_points: a.total_points,
      title: a.title,
    },
    questions: questions.map((q) => {
      const answer = answers.get(String(q.id));
      return {
        ...q,
        selected_option_ids: (answer?.selected_option_ids || []).map(String),
        answered: Boolean(answer?.selected_option_ids?.length || answer?.answer_data != null),
      answer_data: answer?.answer_data ?? null,
      manual_feedback: answer?.manual_feedback ?? null,
      manual_evaluated_at: answer?.manual_evaluated_at ?? null,
        manual_evaluated_by: answer?.manual_evaluated_by ?? null,
        is_correct: answer?.is_correct ?? null,
        awarded_points: Number(answer?.awarded_points || 0),
      };
    }),
  });
});

const authorizeAttemptAnswers = asyncRoute(async (req,res) => {
  const id = integer(req.params.attemptId);
  if (!id) return fail(res,400,"ID invalid.");
  if (!isManager(req)) return fail(res,403,"Acces interzis.");
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const r = await c.query(`SELECT a.*, t.created_by, v.reveal_answers FROM professional_test_attempts a JOIN professional_test_versions v ON v.id=a.version_id JOIN professional_tests t ON t.id=v.test_id WHERE a.id=$1 FOR UPDATE OF a`,[id]);
    const a = r.rows[0];
    if (!a || !canManage(req,a)) { await c.query("ROLLBACK"); return fail(res,404,"Lucrare indisponibilă."); }
    if (!['SUBMITTED','EXPIRED'].includes(a.status) || a.manual_pending || a.reveal_answers !== 'MANUAL') { await c.query("ROLLBACK"); return fail(res,409,"Autorizarea este permisă doar pentru încercări finalizate și evaluate, cu politica manuală."); }
    const result = await c.query(`UPDATE professional_test_attempts SET answers_authorized_at=COALESCE(answers_authorized_at,now()), answers_authorized_by=CASE WHEN answers_authorized_at IS NULL THEN $2 ELSE answers_authorized_by END WHERE id=$1 RETURNING answers_authorized_at,answers_authorized_by`,[id,req.user.id]);
    await c.query("COMMIT");
    res.json(result.rows[0]);
  } catch(e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
});

const gradeManualAttempt = asyncRoute(async (req,res)=>{
  const id=integer(req.params.attemptId), grades=req.body?.grades;
  if(!id||!Array.isArray(grades)||!grades.length||grades.length>10000||!grades.every(g=>g&&integer(g.question_id)&&typeof g.points==='number'&&Number.isFinite(g.points)&&g.points>=0&&Math.abs(g.points*100-Math.round(g.points*100))<1e-7&&typeof g.feedback==='string'&&g.feedback.trim().length>0&&g.feedback.length<=4000)||new Set(grades.map(g=>String(g.question_id))).size!==grades.length) return fail(res,400,"Evaluare manuală invalidă.");
  if(!isManager(req))return fail(res,403,"Acces interzis.");
  const c=await pool.connect();
  try {
    await c.query("BEGIN");
    const r=await c.query(`SELECT a.*,t.created_by,v.passing_percentage,v.max_grade,v.rounding_mode,v.notify_result FROM professional_test_attempts a JOIN professional_test_versions v ON v.id=a.version_id JOIN professional_tests t ON t.id=v.test_id WHERE a.id=$1 FOR UPDATE OF a`,[id]);
    const a=r.rows[0];
    if(!a||!canManage(req,a)){await c.query("ROLLBACK");return fail(res,404,"Lucrare indisponibilă.");}
    if(!a.manual_pending||!['SUBMITTED','EXPIRED'].includes(a.status)){await c.query("ROLLBACK");return fail(res,409,"Lucrarea nu mai așteaptă evaluare manuală.");}
    const pending=await c.query(`SELECT ans.id,ans.question_id,q.points FROM professional_test_attempt_answers ans JOIN professional_test_questions q ON q.id=ans.question_id AND q.version_id=ans.version_id WHERE ans.attempt_id=$1 AND q.question_type='FREE_TEXT' AND ans.answer_data IS NOT NULL AND ans.manual_evaluated_at IS NULL AND ans.awarded_points IS NULL FOR UPDATE OF ans`,[id]);
    if(!pending.rowCount||grades.length!==pending.rowCount||!pending.rows.every(row=>grades.some(g=>String(g.question_id)===String(row.question_id)&&g.points<=Number(row.points)))){await c.query("ROLLBACK");return fail(res,400,"Acordă un punctaj valid pentru fiecare răspuns în așteptare.");}
    for(const row of pending.rows){const g=grades.find(x=>String(x.question_id)===String(row.question_id));await c.query("UPDATE professional_test_attempt_answers SET awarded_points=$2,is_correct=$3,manual_evaluated_by=$4,manual_evaluated_at=now(),manual_feedback=$5 WHERE id=$1",[row.id,g.points,g.points===Number(row.points),req.user.id,g.feedback.trim()]);}
    const earned=Number((await c.query("SELECT COALESCE(SUM(awarded_points),0) AS n FROM professional_test_attempt_answers WHERE attempt_id=$1",[id])).rows[0].n);
    const total=Number(a.total_points);
    if(!Number.isFinite(total)||earned>total||earned<0)throw new Error("Punctaj inconsistent.");
    const {pct,grade,passed}=calculateGrade(earned,total,a);
    await c.query("UPDATE professional_test_attempts SET earned_points=$2,percentage=$3,grade=$4,passed=$5,manual_pending=false WHERE id=$1",[id,earned,pct,grade,passed]);
    await queueFinalResult(c,a,a);
    await c.query("COMMIT");res.json({message:"Evaluarea a fost finalizată."});
  } catch(e){await c.query("ROLLBACK");throw e;} finally {c.release();}
});

const managerResults = asyncRoute(async (req, res) => {
  const id = integer(req.params.versionId);
  if (!id) return fail(res, 400, "ID invalid.");
  const v = await versionAccess(pool, id);
  if (!v) return fail(res, 404, "Versiune inexistentă.");
  if (!canManage(req, v)) return fail(res, 403, "Acces interzis.");
  const r = await pool.query(
    `SELECT a.id, a.version_id, a.assignment_id, a.user_name_snapshot, a.attempt_number,
            a.status, a.completion_reason, a.started_at, a.submitted_at,
            CASE WHEN a.submitted_at IS NOT NULL
              THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.submitted_at-a.started_at))))::int
              ELSE NULL END AS duration_seconds,
            a.percentage, a.grade, a.passed, a.manual_pending, t.title AS test_title,
            t.category AS category_name,
            (COALESCE(a.applied_integrity_policy,CASE WHEN v.monitor_tabs THEN 'AUTO_FINISH' ELSE 'OFF' END) <> 'OFF') AS monitor_tabs, COALESCE(a.applied_warning_limit,v.tab_warning_limit) AS tab_warning_limit, a.applied_integrity_policy AS integrity_policy, v.notify_result,
            d.status AS result_email_status, d.created_at AS result_email_created_at,
            d.updated_at AS result_email_updated_at, d.detail AS result_email_detail,
            (SELECT COUNT(*)::int FROM professional_test_integrity_events e WHERE e.attempt_id=a.id) AS tab_event_count,
            COALESCE((SELECT jsonb_agg(recent.created_at ORDER BY recent.created_at DESC) FROM (
              SELECT e.created_at FROM professional_test_integrity_events e
              WHERE e.attempt_id=a.id ORDER BY e.created_at DESC LIMIT 100
            ) recent), '[]'::jsonb) AS tab_event_times,
            COALESCE((SELECT jsonb_agg(to_jsonb(recent) ORDER BY recent.created_at DESC,recent.event_number DESC) FROM (
              SELECT e.created_at,e.event_kind,e.applied_policy,e.event_number,e.action_taken FROM professional_test_integrity_events e
              WHERE e.attempt_id=a.id ORDER BY e.created_at DESC,e.event_id DESC LIMIT 100
            ) recent), '[]'::jsonb) AS integrity_events
     FROM professional_test_attempts a
     JOIN professional_test_versions v ON v.id = a.version_id
     JOIN professional_tests t ON t.id = v.test_id
     LEFT JOIN professional_test_result_deliveries d ON d.attempt_id=a.id
     WHERE a.version_id=$1
     ORDER BY a.started_at DESC, a.id DESC LIMIT 500`,
    [id],
  );
  res.json({ results: r.rows });
});
const createGroup = asyncRoute(async (req, res) => {
  const name = String(req.body.name || "").trim();
  if (!name || name.length > 150) return fail(res, 400, "Nume invalid.");
  const r = await pool.query(
    "INSERT INTO professional_test_groups(name,description,created_by) VALUES($1,$2,$3) RETURNING *",
    [name, req.body.description || null, req.user.id],
  );
  res.status(201).json({ group: r.rows[0] });
});
const addGroupMember = asyncRoute(async (req, res) => {
  const gid = integer(req.params.groupId),
    uid = integer(req.body.user_id);
  if (!gid || !uid) return fail(res, 400, "ID invalid.");
  const g = await pool.query("SELECT * FROM professional_test_groups WHERE id=$1", [gid]);
  if (!g.rowCount) return fail(res, 404, "Grup inexistent.");
  if (!canManage(req, g.rows[0])) return fail(res, 403, "Acces interzis.");
  const u = await pool.query("SELECT id FROM users WHERE id=$1 AND is_active=true", [uid]);
  if (!u.rowCount) return fail(res, 400, "Utilizator invalid.");
  await pool.query(
    "INSERT INTO professional_test_group_members(group_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    [gid, uid],
  );
  res.json({ added: true });
});

// Grupurile sunt vizibile tuturor managerilor; modificarea este rezervata
// administratorului sau creatorului grupului.
const listGroups = asyncRoute(async (req, res) => {
  const result = await pool.query(`
    SELECT g.id, g.name, g.description, g.created_by, g.created_at, g.updated_at,
           COUNT(u.id)::int AS member_count
    FROM professional_test_groups g
    LEFT JOIN professional_test_group_members gm ON gm.group_id = g.id
    LEFT JOIN users u ON u.id = gm.user_id AND u.is_active = true
    GROUP BY g.id
    ORDER BY LOWER(g.name), g.id
  `);
  res.json({ groups: result.rows.map((g) => ({ ...g, can_edit: canManage(req, g) })) });
});

const getGroup = asyncRoute(async (req, res) => {
  const gid = integer(req.params.groupId);
  if (!gid) return fail(res, 400, "ID grup invalid.");
  const group = await pool.query("SELECT * FROM professional_test_groups WHERE id=$1", [gid]);
  if (!group.rowCount) return fail(res, 404, "Grup inexistent.");
  const members = await pool.query(
    `
    SELECT u.id, u.full_name, u.username, u.is_active, gm.added_at
    FROM professional_test_group_members gm
    JOIN users u ON u.id = gm.user_id
    WHERE gm.group_id=$1
    ORDER BY LOWER(COALESCE(u.full_name, u.username)), u.id
  `,
    [gid],
  );
  res.json({
    group: { ...group.rows[0], can_edit: canManage(req, group.rows[0]) },
    members: members.rows,
  });
});

const updateGroup = asyncRoute(async (req, res) => {
  const gid = integer(req.params.groupId);
  if (!gid) return fail(res, 400, "ID grup invalid.");
  const b = req.body || {};
  if (b.name === undefined && b.description === undefined)
    return fail(res, 400, "Nu au fost furnizate modificari.");
  const name = b.name === undefined ? null : String(b.name ?? "").trim();
  const description = b.description === undefined ? null : String(b.description ?? "").trim();
  if (name !== null && (!name || name.length > 150)) return fail(res, 400, "Nume invalid.");
  if (description !== null && description.length > 2000)
    return fail(res, 400, "Descrierea este prea lunga.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query(
      "SELECT * FROM professional_test_groups WHERE id=$1 FOR UPDATE",
      [gid],
    );
    if (!found.rowCount) {
      await client.query("ROLLBACK");
      return fail(res, 404, "Grup inexistent.");
    }
    if (!canManage(req, found.rows[0])) {
      await client.query("ROLLBACK");
      return fail(res, 403, "Acces interzis.");
    }
    const updated = await client.query(
      `
      UPDATE professional_test_groups
      SET name=COALESCE($2,name),
          description=CASE WHEN $3::boolean THEN $4 ELSE description END,
          updated_at=now()
      WHERE id=$1 RETURNING *
    `,
      [gid, name, b.description !== undefined, description || null],
    );
    await client.query("COMMIT");
    res.json({ group: updated.rows[0] });
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
});

const removeGroupMember = asyncRoute(async (req, res) => {
  const gid = integer(req.params.groupId);
  const uid = integer(req.params.userId);
  if (!gid || !uid) return fail(res, 400, "ID invalid.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const group = await client.query(
      "SELECT * FROM professional_test_groups WHERE id=$1 FOR UPDATE",
      [gid],
    );
    if (!group.rowCount) {
      await client.query("ROLLBACK");
      return fail(res, 404, "Grup inexistent.");
    }
    if (!canManage(req, group.rows[0])) {
      await client.query("ROLLBACK");
      return fail(res, 403, "Acces interzis.");
    }
    const removed = await client.query(
      "DELETE FROM professional_test_group_members WHERE group_id=$1 AND user_id=$2 RETURNING user_id",
      [gid, uid],
    );
    await client.query("UPDATE professional_test_groups SET updated_at=now() WHERE id=$1", [gid]);
    await client.query("COMMIT");
    res.json({ removed: !!removed.rowCount, user_id: uid });
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
});

const addGroupMembers = asyncRoute(async (req, res) => {
  const gid = integer(req.params.groupId);
  const raw = req.body?.user_ids;
  if (!gid || !Array.isArray(raw) || raw.length < 1 || raw.length > 1000)
    return fail(res, 400, "Lista membrilor este invalida (1-1000 utilizatori).");
  const ids = raw.map(integer);
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length)
    return fail(res, 400, "Lista contine ID-uri invalide sau duplicate.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const group = await client.query(
      "SELECT * FROM professional_test_groups WHERE id=$1 FOR UPDATE",
      [gid],
    );
    if (!group.rowCount) {
      await client.query("ROLLBACK");
      return fail(res, 404, "Grup inexistent.");
    }
    if (!canManage(req, group.rows[0])) {
      await client.query("ROLLBACK");
      return fail(res, 403, "Acces interzis.");
    }
    const users = await client.query(
      "SELECT id FROM users WHERE id=ANY($1::int[]) AND is_active=true",
      [ids],
    );
    if (users.rowCount !== ids.length) {
      await client.query("ROLLBACK");
      return fail(res, 400, "Unul sau mai multi utilizatori nu exista sau sunt inactivi.");
    }
    const added = await client.query(
      `
      INSERT INTO professional_test_group_members(group_id,user_id)
      SELECT $1, unnest($2::int[])
      ON CONFLICT (group_id,user_id) DO NOTHING
      RETURNING user_id
    `,
      [gid, ids],
    );
    await client.query("UPDATE professional_test_groups SET updated_at=now() WHERE id=$1", [gid]);
    await client.query("COMMIT");
    res.json({ added_count: added.rowCount, already_members: ids.length - added.rowCount });
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
});

// Stergere definitiva a unui test si a datelor sale dependente. Doar ADMIN.

const deleteTest = asyncRoute(async (req, res) => {
  const testId = integer(req.params.testId);

  if (!testId) {
    return fail(res, 400, "ID test invalid.");
  }

  if (req.user.role !== "ADMIN") {
    return fail(res, 403, "Doar administratorul poate gestiona această operațiune.");
  }

  const result = await pool.query(
    `SELECT id, title, archived_at
     FROM professional_tests
     WHERE id = $1`,
    [testId],
  );

  if (!result.rowCount) {
    return fail(res, 404, "Testul nu există.");
  }

  return fail(
    res,
    409,
    "Ștergerea definitivă este temporar dezactivată pentru protejarea istoricului evaluărilor.",
  );
});

// Arhivare reversibilă: nu modifică versiunile, atribuirile sau rezultatele.
const setArchiveState = (archived) => asyncRoute(async (req, res) => {
  const testId = integer(req.params.testId);
  if (!testId) return fail(res, 400, "ID test invalid.");
  if (req.user.role !== "ADMIN") return fail(res, 403, "Acces interzis.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      "SELECT id, title, archived_at FROM professional_tests WHERE id=$1 FOR UPDATE",
      [testId],
    );
    const test = result.rows[0];
    if (!test) {
      await client.query("ROLLBACK");
      return fail(res, 404, "Testul nu există.");
    }
    if (Boolean(test.archived_at) === archived) {
      await client.query("COMMIT");
      return res.json({ test, message: archived ? "Testul este deja arhivat." : "Testul este deja activ." });
    }
    if (archived) {
      const pending = await client.query(
        `SELECT COUNT(*)::int AS total FROM professional_test_attempts a
         JOIN professional_test_versions v ON v.id=a.version_id
         WHERE v.test_id=$1 AND a.status='IN_PROGRESS'`, [testId],
      );
      if (pending.rows[0].total > 0) {
        await client.query("ROLLBACK");
        return fail(res, 409, "Testul are încercări nefinalizate. Finalizează-le înainte de arhivare.");
      }
    }
    const updated = await client.query(
      `UPDATE professional_tests SET archived_at=CASE WHEN $2::boolean THEN now() ELSE NULL END,
       updated_at=now() WHERE id=$1 RETURNING id,title,archived_at`, [testId, archived],
    );
    await client.query("COMMIT");
    return res.json({ test: updated.rows[0], message: archived ? "Test arhivat." : "Test restaurat." });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});
const archiveTest = setArchiveState(true);
const restoreTest = setArchiveState(false);

// Preferințe personale pentru interfața modulului de testare.
// Nu modifică regulile versiunilor publicate și nu înlocuiește autorizarea serverului.
const getPreferences = asyncRoute(async (req, res) => {
  const userId = integer(req.user?.id);
  if (!userId) return fail(res, 401, "Autentificare necesară.");

  const result = await pool.query(
    "SELECT preferences, updated_at FROM professional_test_user_preferences WHERE user_id = $1",
    [userId],
  );
  return res.json({
    preferences: result.rows[0]?.preferences ?? {},
    updated_at: result.rows[0]?.updated_at ?? null,
  });
});

const savePreferences = asyncRoute(async (req, res) => {
  const userId = integer(req.user?.id);
  if (!userId) return fail(res, 401, "Autentificare necesară.");

  const preferences = req.body?.preferences;
  if (
    !preferences ||
    typeof preferences !== "object" ||
    Array.isArray(preferences) ||
    Object.getPrototypeOf(preferences) !== Object.prototype
  ) {
    return fail(res, 400, "Preferințele trebuie să fie un obiect JSON.");
  }

  // Limita previne salvarea unor payloaduri excesive în baza de date.
  const json = JSON.stringify(preferences);
  if (Buffer.byteLength(json, "utf8") > 16384) {
    return fail(res, 413, "Preferințele depășesc limita de 16 KB.");
  }

  // Validăm câmpurile cunoscute, păstrând compatibilitatea cu preferințe suplimentare.
  const enums = {
    grading: ["both", "grade", "percent"],
    rounding: ["one", "integer", "two"],
    navigationMode: ["free", "sequential"],
    scoringMode: ["exact", "partial", "penalized"],
    retryIntervalHours: ["0", "1", "24", "48"],
    tabWarningLimit: ["1", "2", "3", "5", "10"],
    idleWarningMinutes: ["0", "2", "5", "10", "15", "30"],
    expiryHours: ["24", "48", "72"],
    duration: ["15", "30", "45", "60", "90"],
    validity: ["1", "7", "14", "30"],
  };
  const normalized = { ...preferences, authenticated: true };
  if (Object.hasOwn(preferences, "questionLimit")) {
    if (!validQuestionLimit(preferences.questionLimit))
      return fail(res, 400, "Număr de întrebări invalid.");
    normalized.questionLimit = Number(preferences.questionLimit);
  }
  for (const [key, allowed] of Object.entries(enums)) {
    if (!Object.hasOwn(preferences, key)) continue;
    const value = preferences[key];
    if (
      !(typeof value === "string" || typeof value === "number") ||
      !allowed.includes(String(value))
    ) {
      return fail(res, 400, `Preferință invalidă: ${key}.`);
    }
    normalized[key] = String(value);
  }
  for (const [key, min, max] of [
    ["threshold", 0, 100],
    ["maxGrade", 1, 10],
    ["attempts", 1, 100],
  ]) {
    if (!Object.hasOwn(preferences, key)) continue;
    const raw = preferences[key];
    const value = Number(raw);
    if (
      !(typeof raw === "number" || (typeof raw === "string" && raw.trim())) ||
      !Number.isFinite(value) ||
      value < min ||
      value > max ||
      (key === "attempts" && !Number.isInteger(value))
    ) {
      return fail(res, 400, `Preferință numerică invalidă: ${key}.`);
    }
    normalized[key] = value;
  }
  for (const key of [
    "allowRetake",
    "showGrade",
    "showAnswers",
    "showExplanations",
    "notifyAssignment",
    "notifyExpiry",
    "shuffleQuestions",
    "shuffleAnswers",
    "monitorTabs",
    "notifyResult",
    "idleAutoFinish",
  ]) {
    if (Object.hasOwn(preferences, key) && typeof preferences[key] !== "boolean")
      return fail(res, 400, `Preferință invalidă: ${key}.`);
  }
  const configKeys = new Set([
    "grading",
    "threshold",
    "maxGrade",
    "rounding",
    "attempts",
    "allowRetake",
    "retryIntervalHours",
    "questionLimit",
    "navigationMode",
    "scoringMode",
    "monitorTabs",
    "tabWarningLimit",
    "showGrade",
    "showAnswers",
    "showExplanations",
    "notifyAssignment",
    "notifyExpiry",
    "expiryHours",
    "duration",
    "validity",
    "shuffleQuestions",
    "shuffleAnswers",
    "idleWarningMinutes",
    "notifyResult",
    "idleAutoFinish",
  ]);
  const validConfig = (obj) => {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    return Object.entries(obj).every(([k, v]) => {
      if (!configKeys.has(k)) return false;
      if (enums[k]) return ["string", "number"].includes(typeof v) && enums[k].includes(String(v));
      if (k === "questionLimit") return validQuestionLimit(v);
      const bounds = { threshold: [0, 100], maxGrade: [1, 10], attempts: [1, 100] }[k];
      if (bounds)
        return (
          (typeof v === "number" || (typeof v === "string" && v.trim())) &&
          Number.isFinite(Number(v)) &&
          Number(v) >= bounds[0] &&
          Number(v) <= bounds[1] &&
          (k !== "attempts" || Number.isInteger(Number(v)))
        );
      return typeof v === "boolean";
    });
  };
  if (Object.hasOwn(preferences, "personalCategories")) {
    const a = preferences.personalCategories;
    if (
      !Array.isArray(a) ||
      a.length > 30 ||
      a.some((x) => typeof x !== "string" || !x.trim() || x.length > 100) ||
      new Set(a.map((x) => x.trim().toLocaleLowerCase("ro"))).size !== a.length
    )
      return fail(res, 400, "Categorii personale invalide.");
    normalized.personalCategories = a.map((x) => x.trim());
  }
  if (Object.hasOwn(preferences, "personalTemplates")) {
    const a = preferences.personalTemplates;
    if (
      !Array.isArray(a) ||
      a.length > 10 ||
      a.some(
        (t) =>
          !t ||
          typeof t.name !== "string" ||
          !t.name.trim() ||
          t.name.length > 60 ||
          !validConfig(t.config),
      ) ||
      new Set(a.map((t) => t.name.trim().toLocaleLowerCase("ro"))).size !== a.length
    )
      return fail(res, 400, "Șabloane personale invalide.");
    normalized.personalTemplates = a.map((t) => ({ name: t.name.trim(), config: t.config }));
  }
  // Opțiunile fără implementare nu trebuie să sugereze protecții active.
  normalized.notifyPublish = false;
  normalized.blockNavigation = false;

  const result = await pool.query(
    `INSERT INTO professional_test_user_preferences (user_id, preferences)
     VALUES ($1, $2::jsonb)
     ON CONFLICT (user_id)
     DO UPDATE SET preferences = EXCLUDED.preferences, updated_at = NOW()
     RETURNING preferences, updated_at`,
    [userId, JSON.stringify(normalized)],
  );

  return res.json({
    message: "Preferințele au fost salvate.",
    preferences: result.rows[0].preferences,
    updated_at: result.rows[0].updated_at,
  });
});

// Statistici complete, fără limitele listelor de administrare.
const dashboardStats = asyncRoute(async (req, res) => {
  if (!isManager(req)) return fail(res, 403, "Acces interzis.");
  const result = await pool.query(
    `
    WITH scoped_tests AS (
      SELECT id FROM professional_tests
      WHERE archived_at IS NULL AND ($1 = 'ADMIN' OR created_by = $2)
    ), scoped_attempts AS (
      SELECT a.status, a.passed, a.started_at
      FROM professional_test_attempts a
      JOIN professional_test_versions v ON v.id = a.version_id
      JOIN scoped_tests t ON t.id = v.test_id
    )
    SELECT
      (SELECT COUNT(*)::int FROM scoped_tests) AS total_tests,
      (SELECT COUNT(DISTINCT u.id)::int
       FROM scoped_tests t
       JOIN professional_test_versions v ON v.test_id=t.id
       JOIN professional_test_assignments pa ON pa.version_id=v.id AND pa.revoked_at IS NULL
       JOIN users u ON u.is_active=TRUE AND (
         pa.target_type='ALL' OR (pa.target_type='USER' AND pa.user_id=u.id)
         OR (pa.target_type='GROUP' AND EXISTS (
           SELECT 1 FROM professional_test_group_members gm
           WHERE gm.group_id=pa.group_id AND gm.user_id=u.id
         ))
       )) AS unique_recipients,
      (SELECT COUNT(*)::int FROM scoped_tests t WHERE EXISTS (
        SELECT 1 FROM professional_test_versions v WHERE v.test_id=t.id
        AND v.status='PUBLISHED'
        AND (v.available_from IS NULL OR v.available_from<=NOW())
        AND (v.available_until IS NULL OR v.available_until>=NOW())
      )) AS active_tests,
      COUNT(*)::int AS total_attempts,
      COUNT(*) FILTER (WHERE status IN ('SUBMITTED','EXPIRED'))::int AS completed,
      COUNT(*) FILTER (WHERE status IN ('SUBMITTED','EXPIRED') AND passed IS TRUE)::int AS passed,
      COUNT(*) FILTER (WHERE status IN ('SUBMITTED','EXPIRED') AND passed IS FALSE)::int AS failed
    FROM scoped_attempts`,
    [req.user.role, req.user.id],
  );
  const stats = result.rows[0];
  const evaluated = stats.passed + stats.failed;
  res.json({
    stats: { ...stats, evaluated, pass_rate: evaluated ? (100 * stats.passed) / evaluated : null },
  });
});

// Media IDs in the participant response are restricted to questions visible in the attempt.
async function canReadAttemptMedia(attemptId,userId,mediaId) {
  const r=await pool.query('SELECT * FROM professional_test_attempts WHERE id=$1 AND user_id_snapshot=$2',[attemptId,userId]);
  if(!r.rowCount)return false;
  const a=r.rows[0];
  let qs;
  if(a.status==='IN_PROGRESS'){
    if(new Date(a.expires_at).getTime()<=Date.now())return false;
    qs=visibleQuestions(await orderedAttemptQuestions(pool,a),a.current_question_index,await navigationModeFor(pool,a));
  }else if(['SUBMITTED','EXPIRED'].includes(a.status)){
    qs=await attemptQuestionList(pool,a);
  }else return false;
  const id=mediaId.toLowerCase();
  return qs.some(q=>(q.media_ids||[]).some(x=>String(x).toLowerCase()===id)||(q.options||[]).some(o=>String(o.media_id).toLowerCase()===id)||interactive.publicMediaRefs(q.question_type,q.interactive_config).some(x=>String(x).toLowerCase()===id));
}

module.exports = {
  canReadAttemptMedia,
  getIntegritySettings,
  saveIntegritySettings,
  processExpiredTestAttempts,
  dashboardStats,
  getPreferences,
  savePreferences,
  deleteTest,
  archiveTest,
  restoreTest,
  createTest,
  listTests,
  updateDraft,
  getVersion,
  editQuestion,
  deleteQuestion,
  duplicateQuestion,
  saveQuestion,
  getQuestions,
  publish,
  newVersion,
  eligibleUsers,
  assign,
  listAssigned,
  startAttempt,
  attemptData,
  saveAnswer,
  submit,
  myResults,
  attemptReview,
  managerResults,
  managerAttemptReview,
  gradeManualAttempt,
  authorizeAttemptAnswers,
  listVersionAssignments,
  createGroup,
  addGroupMember,
  addGroupMembers,
  listGroups,
  getGroup,
  updateGroup,
  removeGroupMember,
};
