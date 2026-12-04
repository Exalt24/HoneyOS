import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRoleChange } from '../src/roles.js';

const admin = { uid: 'admin1', role: 'admin' };

test('an administrator may set another person to member or admin', () => {
  assert.equal(checkRoleChange(admin, 'u2', 'member'), null);
  assert.equal(checkRoleChange(admin, 'u2', 'admin'), null);
});

test('no caller is refused as unauthenticated', () => {
  assert.equal(checkRoleChange(null, 'u2', 'admin'), 'unauthenticated');
});

test('a member or a caller with no role is refused', () => {
  assert.equal(checkRoleChange({ uid: 'm', role: 'member' }, 'u2', 'admin'), 'not-admin');
  assert.equal(checkRoleChange({ uid: 'm' }, 'u2', 'admin'), 'not-admin');
  assert.equal(checkRoleChange({ uid: 'm', role: 'ADMIN' }, 'u2', 'admin'), 'not-admin');
});

test('a bad uid is refused', () => {
  assert.equal(checkRoleChange(admin, '', 'member'), 'bad-uid');
  assert.equal(checkRoleChange(admin, 7, 'member'), 'bad-uid');
  assert.equal(checkRoleChange(admin, 'x'.repeat(129), 'member'), 'bad-uid');
});

test('a role outside the list is refused', () => {
  assert.equal(checkRoleChange(admin, 'u2', 'owner'), 'bad-role');
  assert.equal(checkRoleChange(admin, 'u2', undefined), 'bad-role');
});

test('an administrator cannot change their own role', () => {
  assert.equal(checkRoleChange(admin, 'admin1', 'member'), 'own-role');
});
