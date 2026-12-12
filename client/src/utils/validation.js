// Client-side rules mirror the server so obvious mistakes never cost a round trip.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function nameError(value, label, min, max) {
  const text = String(value ?? '').trim();
  if (!text) return `${label} is required.`;
  if (text.length < min || text.length > max) return `${label} must be ${min}–${max} characters.`;
  return null;
}

function emailError(value) {
  const text = String(value ?? '').trim();
  if (!text) return 'Email is required.';
  if (!EMAIL.test(text)) return 'Enter a valid email address.';
  return null;
}

function passwordError(value) {
  const text = String(value ?? '');
  if (!text) return 'Password is required.';
  if (text.length < 8) return 'Use at least 8 characters.';
  if (!/[A-Za-z]/.test(text) || !/\d/.test(text)) return 'Use at least one letter and one digit.';
  return null;
}

// Drops null entries so an empty object means "the form is valid".
function compact(errors) {
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => Boolean(message)));
}

export function validateLogin(values) {
  return compact({
    email: emailError(values.email),
    password: values.password ? null : 'Password is required.',
  });
}

export function validateRegister(values) {
  return compact({
    orgName: nameError(values.orgName, 'Organization name', 2, 80),
    name: nameError(values.name, 'Your name', 2, 60),
    email: emailError(values.email),
    password: passwordError(values.password),
  });
}

export function validateMember(values) {
  return compact({
    name: nameError(values.name, 'Name', 2, 60),
    email: emailError(values.email),
    password: passwordError(values.password),
  });
}

export const MAX_TAGS = 10;
export const MAX_TAG_LENGTH = 30;

function titleError(value) {
  const text = String(value ?? '').trim();
  if (!text) return 'Title is required.';
  if (text.length > 150) return 'Title must be 150 characters or fewer.';
  return null;
}

function tagsError(tags = []) {
  if (!Array.isArray(tags) || tags.length === 0) return null;
  if (tags.length > MAX_TAGS) return `Use at most ${MAX_TAGS} tags.`;
  if (tags.some((tag) => tag.length > MAX_TAG_LENGTH)) {
    return `Each tag must be at most ${MAX_TAG_LENGTH} characters.`;
  }
  return null;
}

export function validateNote(values) {
  const content = String(values.content ?? '').trim();

  return compact({
    title: titleError(values.title),
    content: !content
      ? 'Content is required.'
      : content.length > 20000
        ? 'Content must be 20,000 characters or fewer.'
        : null,
    tags: tagsError(values.tags),
  });
}

export function validateAssetMeta(values) {
  const description = String(values.description ?? '').trim();

  return compact({
    title: titleError(values.title),
    description:
      description.length > 1000 ? 'Description must be 1,000 characters or fewer.' : null,
    tags: tagsError(values.tags),
  });
}

// Server details are [{ path, message }]. The form only needs the field name.
export function mapServerErrors(error) {
  const failures = {};
  for (const detail of error?.details ?? []) {
    const field = String(detail.path ?? '')
      .split('.')
      .pop();
    if (field && !failures[field]) failures[field] = detail.message;
  }
  return failures;
}
