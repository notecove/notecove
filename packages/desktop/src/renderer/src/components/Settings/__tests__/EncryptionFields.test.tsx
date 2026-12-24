import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  EncryptionFields,
  emptyEncryptionInput,
  isEncryptionInputValid,
  type EncryptionInput,
} from '../EncryptionFields';
import { ENCRYPTION_SCOPE_NOTICE } from '../encryption-scope-notice';
import { ENCRYPTION_BETA_WARNING, ENCRYPTION_BETA_ACK_LABEL } from '@notecove/shared';

const Harness: React.FC<{ onChange: (v: EncryptionInput) => void }> = ({ onChange }) => {
  const [v, setV] = useState(emptyEncryptionInput());
  return (
    <EncryptionFields
      value={v}
      onChange={(n) => {
        setV(n);
        onChange(n);
      }}
    />
  );
};

describe('EncryptionFields', () => {
  it('collects passphrase, confirmation and defaults to remembering on this device', async () => {
    const onChange = jest.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: 'correct horse' } });
    fireEvent.change(screen.getByLabelText('Confirm passphrase'), {
      target: { value: 'correct horse' },
    });
    const last = onChange.mock.calls.at(-1)![0] as EncryptionInput;
    expect(last).toMatchObject({
      passphrase: 'correct horse',
      confirm: 'correct horse',
      mode: 'passwordless',
    });
    expect(screen.queryByLabelText('Local password')).toBeNull();
  });

  it('asks for a local password in password mode', async () => {
    const onChange = jest.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByLabelText(/ask for a password/i));
    fireEvent.change(screen.getByLabelText('Local password'), { target: { value: 'lp-secret' } });
    expect((onChange.mock.calls.at(-1)![0] as EncryptionInput).localPassword).toBe('lp-secret');
  });

  it('flags a mismatching confirmation', async () => {
    render(<Harness onChange={jest.fn()} />);
    fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: 'correct horse' } });
    fireEvent.change(screen.getByLabelText('Confirm passphrase'), { target: { value: 'nope' } });
    expect(screen.getByLabelText('Confirm passphrase')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('EncryptionFields scope notice', () => {
  it('says the local database and caches are not encrypted', () => {
    render(<Harness onChange={jest.fn()} />);
    expect(screen.getByText(ENCRYPTION_SCOPE_NOTICE)).toBeInTheDocument();
    expect(ENCRYPTION_SCOPE_NOTICE).toMatch(/local database/i);
  });
});

describe('EncryptionFields beta warning', () => {
  it('shows the beta warning and an unchecked acknowledgement', () => {
    render(<Harness onChange={jest.fn()} />);
    expect(screen.getByText(ENCRYPTION_BETA_WARNING)).toBeInTheDocument();
    expect(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL)).not.toBeChecked();
  });

  it('records the acknowledgement', () => {
    const onChange = jest.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
    expect((onChange.mock.calls.at(-1)![0] as EncryptionInput).betaAcknowledged).toBe(true);
  });

  it('shows an extra beta note when given one', () => {
    render(
      <EncryptionFields value={emptyEncryptionInput()} onChange={jest.fn()} betaNote="Extra" />
    );
    expect(screen.getByText('Extra')).toBeInTheDocument();
  });
});

describe('isEncryptionInputValid', () => {
  const ok = {
    ...emptyEncryptionInput(),
    passphrase: 'longenough',
    confirm: 'longenough',
    betaAcknowledged: true,
  };
  it('requires the beta warning to be acknowledged', () => {
    expect(isEncryptionInputValid({ ...ok, betaAcknowledged: false })).toBe(false);
  });
  it('requires 8+ matching characters', () => {
    expect(isEncryptionInputValid(ok)).toBe(true);
    expect(isEncryptionInputValid({ ...ok, passphrase: 'short', confirm: 'short' })).toBe(false);
    expect(isEncryptionInputValid({ ...ok, confirm: 'different1' })).toBe(false);
  });
  it('requires a local password in password mode', () => {
    expect(isEncryptionInputValid({ ...ok, mode: 'password' })).toBe(false);
    expect(isEncryptionInputValid({ ...ok, mode: 'password', localPassword: 'x' })).toBe(true);
  });
});
