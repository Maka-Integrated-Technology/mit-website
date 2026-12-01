#!/usr/bin/env node
/**
 * Tests for Code.gs, the Google Apps Script behind the bootcamp form.
 *
 * Code.gs is loaded in a Node vm sandbox with fake versions of the Google
 * services it uses (sheet, lock, cache, properties, URL fetch), so the real
 * validation, sheet-writing and Resend logic runs without touching Google or
 * Resend. A load failure (for example a duplicate declaration left by a merge)
 * fails every test. Run with: npm run test:apps-script
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./Code.gs", import.meta.url), "utf8");
const json = JSON.stringify;

function makeSheet(initial = []) {
  const grid = initial.map((row) => row.slice());
  // A leading apostrophe is Google Sheets' hidden "treat as text" prefix.
  const store = (value) =>
    typeof value === "string" && value.startsWith("'") ? value.slice(1) : value;
  const cell = (r, c) => (grid[r - 1] || [])[c - 1] ?? "";
  const block = (r, c, rows, cols, read) =>
    Array.from({ length: rows }, (_, i) =>
      Array.from({ length: cols }, (_, j) => read(cell(r + i, c + j)))
    );

  return {
    grid,
    getLastRow: () => grid.length,
    getLastColumn: () =>
      grid.reduce((max, row) => Math.max(max, row.length), 0),
    appendRow: (row) => grid.push(row.map(store)),
    setFrozenRows() {},
    getRange: (r, c, rows = 1, cols = 1) => ({
      getDisplayValues: () => block(r, c, rows, cols, String),
      getValues: () => block(r, c, rows, cols, (value) => value),
      getValue: () => cell(r, c),
      setValue: (value) => {
        grid[r - 1] = grid[r - 1] || [];
        grid[r - 1][c - 1] = store(value);
      },
    }),
  };
}

function makeEnv({
  rows = [],
  failLock = false,
  props = { RESEND_API_KEY: "re_test_key" },
  status = 200,
  fetchThrows = false,
} = {}) {
  const sheet = makeSheet(rows);
  const requests = []; // every call made to Resend
  const state = { status, fetchThrows, props: { ...props } };
  const cache = new Map();
  const logs = [];

  const context = {
    console: {
      error: (...args) => logs.push(args.join(" ")),
      log: (...args) => logs.push(args.join(" ")),
    },
    ContentService: {
      MimeType: { TEXT: "TEXT" },
      createTextOutput: (text) => ({
        text,
        setMimeType() {
          return this;
        },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        waitLock() {
          if (failLock) throw new Error("lock timeout");
        },
        releaseLock() {},
      }),
    },
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: (name) => (name === "Applications" ? sheet : null),
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (key) => cache.get(key) ?? null,
        put: (key, value) => cache.set(key, value),
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => state.props[key] ?? null,
      }),
    },
    UrlFetchApp: {
      fetch: (url, options) => {
        if (state.fetchThrows) throw new Error("DNS error");
        requests.push({ url, options, body: JSON.parse(options.payload) });
        return {
          getResponseCode: () => state.status,
          getContentText: () =>
            state.status < 300
              ? '{"id":"abc"}'
              : '{"name":"validation_error","message":"nope"}',
        };
      },
    },
  };

  vm.createContext(context);
  vm.runInContext(source, context);

  return {
    context,
    sheet,
    requests,
    state,
    logs,
    core: Array.from(vm.runInContext("CORE_HEADERS", context)),
    post: (parameters) => context.doPost({ parameter: parameters }).text,
  };
}

const valid = {
  action: "register",
  applicationId: "11111111-2222-3333-4444-555555555555",
  fullName: "Ada Obi",
  email: "Ada@Example.com",
  phone: "08031234567",
  location: "Lagos, Nigeria",
  track: "DevOps",
  currentStatus: "Student",
  experience: "New to this",
  motivation: "Learn",
  goal: "Job",
  availability: "Yes, I can commit to the full 3 months",
  equipment: "Yes",
  tuitionAcknowledged: "Yes",
  dataConsent: "Yes",
  hp_field: "",
};
const pay = { ...valid, action: "payment_confirmation" };
const paymentRequests = (env) =>
  env.requests.filter((r) => /payment confirmation/.test(r.body.subject));
const rejectionAlerts = (env) =>
  env.requests.filter((r) => /rejected a submission/.test(r.body.subject));

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log("ok    " + name);
  } catch (error) {
    failed++;
    console.log("FAIL  " + name + "\n        " + error.message.split("\n")[0]);
  }
}

// ---- the Resend request itself
test("payment email: correct Resend request", () => {
  const env = makeEnv();
  env.post(valid);
  assert.equal(env.post(pay), "ok");
  assert.equal(env.requests.length, 1);
  const request = env.requests[0];
  assert.equal(request.url, "https://api.resend.com/emails");
  assert.equal(request.options.method, "post");
  assert.equal(request.options.contentType, "application/json");
  assert.equal(request.options.headers.Authorization, "Bearer re_test_key");
  assert.equal(request.options.muteHttpExceptions, true);
  assert.equal(json(request.body.to), json(["makatechlimited@gmail.com"]));
  assert.equal(
    request.body.from,
    "Maka Tech Bootcamp <bootcamp@contact.ohealthltd.com>"
  );
  assert.equal(request.body.reply_to, "ada@example.com");
  assert.match(request.body.subject, /Ada Obi/);
  assert.match(request.body.text, /Application ID: 11111111/);
  assert.match(request.body.text, /Sheet row 2 matched/);
});
test("RESEND_FROM property overrides the sender", () => {
  const env = makeEnv({
    props: {
      RESEND_API_KEY: "re_k",
      RESEND_FROM: "Maka <bootcamp@makatechlimited.com>",
    },
  });
  env.post(valid);
  env.post(pay);
  assert.equal(
    env.requests[0].body.from,
    "Maka <bootcamp@makatechlimited.com>"
  );
});
test("API key is never written to the logs or the email body", () => {
  const env = makeEnv({ status: 403 });
  env.post(valid);
  env.post(pay);
  assert.ok(!env.logs.join("\n").includes("re_test_key"));
  assert.ok(!json(env.requests.map((r) => r.body)).includes("re_test_key"));
});
test("successful send stamps a plain timestamp and sends once", () => {
  const env = makeEnv();
  env.post(valid);
  env.post(pay);
  env.post(pay);
  assert.equal(paymentRequests(env).length, 1);
  assert.ok(env.sheet.grid[1][15]);
  assert.ok(!/Email pending/.test(String(env.sheet.grid[1][15])));
});

// ---- failures become "Email pending" and are never lost
for (const [name, options] of [
  ["missing API key", { props: {} }],
  ["Resend 403 (domain not verified)", { status: 403 }],
  ["Resend 401 (bad key)", { status: 401 }],
  ["Resend 429 (rate limit)", { status: 429 }],
  ["Resend 500", { status: 500 }],
  ["network error", { fetchThrows: true }],
]) {
  test(`${name}: payment recorded as pending, response ok`, () => {
    const env = makeEnv(options);
    env.post(valid);
    assert.equal(env.post(pay), "ok");
    assert.match(String(env.sheet.grid[1][15]), /^Email pending — /);
    assert.equal(env.sheet.grid.length, 2);
  });
}
test("pending row is emailed on retry with the same ID, then finalised", () => {
  const env = makeEnv({ status: 500 });
  env.post(valid);
  env.post(pay);
  env.state.status = 200;
  assert.equal(env.post(pay), "ok");
  assert.ok(!/Email pending/.test(String(env.sheet.grid[1][15])));
  const count = env.requests.length;
  env.post(pay);
  assert.equal(env.requests.length, count);
});
test("sendPendingPaymentEmails sends only pending rows, once", () => {
  const env = makeEnv({ status: 500 });
  env.post(valid);
  env.post(pay);
  const other = {
    ...valid,
    applicationId: "bbbbbbbb-0000-0000-0000-000000000000",
    fullName: "Done Person",
  };
  env.state.status = 200;
  env.post(other);
  env.post({ ...other, action: "payment_confirmation" });
  const before = paymentRequests(env).length;
  assert.equal(env.context.sendPendingPaymentEmails(), 1);
  assert.equal(paymentRequests(env).length, before + 1);
  const last = paymentRequests(env).at(-1);
  assert.match(last.body.subject, /Ada Obi/);
  assert.match(last.body.text, /Sent later from sheet row 2/);
  assert.ok(!/Email pending/.test(String(env.sheet.grid[1][15])));
  assert.equal(env.context.sendPendingPaymentEmails(), 0);
});
test("sendPendingPaymentEmails stops at the first failure", () => {
  const env = makeEnv({ status: 500 });
  const second = "cccccccc-0000-0000-0000-000000000000";
  env.post(valid);
  env.post(pay);
  env.post({ ...valid, applicationId: second });
  env.post({ ...pay, applicationId: second });
  const before = env.requests.length;
  assert.equal(env.context.sendPendingPaymentEmails(), 0);
  assert.equal(env.requests.length, before + 1); // tried once, then stopped
  assert.match(String(env.sheet.grid[1][15]), /^Email pending/);
  assert.match(String(env.sheet.grid[2][15]), /^Email pending/);
});
test("sendTestEmail reports success and failure", () => {
  assert.equal(makeEnv().context.sendTestEmail().ok, true);
  const result = makeEnv({ props: {} }).context.sendTestEmail();
  assert.equal(result.ok, false);
  assert.match(result.detail, /RESEND_API_KEY/);
});

// ---- registration, validation, honeypot, IDs
test("valid registration appends row + ID, creates headers, sends no email", () => {
  const env = makeEnv();
  assert.equal(env.post(valid), "ok");
  assert.equal(env.sheet.grid.length, 2);
  assert.equal(
    json(env.sheet.grid[0]),
    json([...env.core, "Application ID", "Payment reported at"])
  );
  assert.equal(env.sheet.grid[1][3], "08031234567");
  assert.equal(env.sheet.grid[1][14], valid.applicationId);
  assert.equal(env.requests.length, 0);
});
test("same application ID twice -> one row", () => {
  const env = makeEnv();
  env.post(valid);
  env.post(valid);
  assert.equal(env.sheet.grid.length, 2);
});
test("honeypot on register -> ok, nothing written, no email", () => {
  const env = makeEnv();
  assert.equal(env.post({ ...valid, hp_field: "x" }), "ok");
  assert.equal(env.sheet.grid.length, 0);
  assert.equal(env.requests.length, 0);
});
test("honeypot on payment -> ok, no email", () => {
  const env = makeEnv();
  assert.equal(env.post({ ...pay, hp_field: "x" }), "ok");
  assert.equal(env.requests.length, 0);
});
for (const [name, patch, code] of [
  ["missing consent", { dataConsent: "" }, "missing_required_fields"],
  ["invalid track", { track: "Hacking" }, "invalid_track"],
  [
    "bogus currentStatus",
    { currentStatus: "<script>x</script>" },
    "invalid_option",
  ],
  ["bad email", { email: "nope" }, "invalid_email"],
  [
    "bad application id",
    { applicationId: "../../etc" },
    "invalid_application_id",
  ],
]) {
  test(`payment: ${name} -> ${code}, no payment email, one alert`, () => {
    const env = makeEnv();
    assert.equal(env.post({ ...pay, ...patch }), code);
    assert.equal(paymentRequests(env).length, 0);
    assert.equal(rejectionAlerts(env).length, 1);
    assert.equal(env.sheet.grid.length, 0);
  });
}
test("rejection alert is throttled to one per hour", () => {
  const env = makeEnv();
  env.post({ ...valid, email: "nope" });
  env.post({ ...valid, track: "Hacking" });
  env.post({ ...pay, availability: "x" });
  assert.equal(rejectionAlerts(env).length, 1);
  assert.match(rejectionAlerts(env)[0].body.text, /invalid_email/);
});
test("honeypot hits do not trigger a rejection alert", () => {
  const env = makeEnv();
  env.post({ ...valid, hp_field: "x", email: "nope" });
  assert.equal(env.requests.length, 0);
});
test("a failing rejection alert does not break the response", () => {
  const env = makeEnv({ status: 500 });
  assert.equal(env.post({ ...valid, email: "nope" }), "invalid_email");
});
test("payment email subject has no newline", () => {
  const env = makeEnv();
  env.post({ ...pay, fullName: "Bob\nBcc: evil@x.com" });
  assert.ok(!/\n/.test(paymentRequests(env)[0].body.subject));
});
test("payment with no prior row -> row created and email says so", () => {
  const env = makeEnv();
  assert.equal(env.post(pay), "ok");
  assert.equal(env.sheet.grid.length, 2);
  assert.match(
    paymentRequests(env)[0].body.text,
    /was created from this payment notice/
  );
});
test("lock timeout -> error and failure alert with details", () => {
  const env = makeEnv({ failLock: true });
  assert.equal(env.post(valid), "error");
  assert.equal(env.requests.length, 1);
  assert.match(env.requests[0].body.subject, /action needed/);
  assert.match(env.requests[0].body.text, /ada@example.com/i);
});
test("a failing failure alert does not throw", () => {
  const env = makeEnv({ failLock: true, status: 500 });
  assert.equal(env.post(valid), "error");
});
test("header mismatch -> error and alert, nothing written", () => {
  const env = makeEnv({ rows: [["wrong", "header"]] });
  assert.equal(env.post(valid), "error");
  assert.equal(env.sheet.grid.length, 1);
  assert.equal(env.requests.length, 1);
});
test("old 14-column sheet is upgraded in place", () => {
  const core = makeEnv().core;
  const env = makeEnv({ rows: [core] });
  assert.equal(env.post(valid), "ok");
  assert.equal(
    json(env.sheet.grid[0]),
    json([...core, "Application ID", "Payment reported at"])
  );
});
test("legacy 15-column sheet (opt-in column) still works", () => {
  const core = makeEnv().core;
  const env = makeEnv({ rows: [[...core, "Maka Tech updates opt-in"]] });
  assert.equal(env.post(valid), "ok");
  assert.equal(env.sheet.grid[1][15], valid.applicationId);
  assert.equal(env.post(pay), "ok");
  assert.ok(env.sheet.grid[1][16]);
});
test("long text is truncated to 1000 characters", () => {
  const env = makeEnv();
  env.post({ ...valid, motivation: "x".repeat(6000) });
  assert.equal(env.sheet.grid[1][8].length, 1000);
});
test("no parameters -> rejected without crashing", () => {
  const env = makeEnv();
  assert.equal(env.context.doPost(undefined).text, "invalid_application_id");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
