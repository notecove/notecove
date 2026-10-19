import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { EncryptionSection } from '../EncryptionSection';
import { emptyWizardEncryption } from '../types';
import { ENCRYPTION_SCOPE_NOTICE } from '../../../src/components/Settings/encryption-scope-notice';
import { ENCRYPTION_BETA_WARNING, ENCRYPTION_BETA_ACK_LABEL } from '@notecove/shared';

describe('EncryptionSection', () => {
  it('shows no notice while encryption is off', () => {
    render(<EncryptionSection value={emptyWizardEncryption()} onChange={jest.fn()} />);
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.queryByLabelText(ENCRYPTION_BETA_ACK_LABEL)).toBeNull();
  });

  it('says the local database and caches are not encrypted once encryption is on', () => {
    render(
      <EncryptionSection
        value={{ ...emptyWizardEncryption(), enabled: true }}
        onChange={jest.fn()}
      />
    );
    expect(screen.getByText(ENCRYPTION_SCOPE_NOTICE)).toBeInTheDocument();
  });

  it('shows the beta warning and an unchecked acknowledgement once encryption is on', () => {
    render(
      <EncryptionSection
        value={{ ...emptyWizardEncryption(), enabled: true }}
        onChange={jest.fn()}
      />
    );
    expect(screen.getByText(ENCRYPTION_BETA_WARNING)).toBeInTheDocument();
    expect(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL)).not.toBeChecked();
  });

  it('records the acknowledgement through onChange', () => {
    const onChange = jest.fn();
    const value = { ...emptyWizardEncryption(), enabled: true };
    render(<EncryptionSection value={value} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
    expect(onChange).toHaveBeenCalledWith({ ...value, betaAcknowledged: true });
  });

  describe('without a system keyring', () => {
    const enabled = { ...emptyWizardEncryption(), enabled: true };

    it('disables automatic unlock and explains why', () => {
      render(
        <EncryptionSection value={enabled} onChange={jest.fn()} passwordlessAvailable={false} />
      );
      expect(screen.getByLabelText('Unlock automatically on this device')).toBeDisabled();
      expect(screen.getByText(/system keyring/i)).toBeInTheDocument();
    });

    it('switches to password mode so a local password is requested', () => {
      const onChange = jest.fn();
      render(
        <EncryptionSection value={enabled} onChange={onChange} passwordlessAvailable={false} />
      );
      expect(onChange).toHaveBeenCalledWith({ ...enabled, mode: 'password' });
    });

    it('leaves an already chosen password mode alone', () => {
      const onChange = jest.fn();
      render(
        <EncryptionSection
          value={{ ...enabled, mode: 'password' }}
          onChange={onChange}
          passwordlessAvailable={false}
        />
      );
      expect(onChange).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Local password')).toBeInTheDocument();
    });
  });

  it('offers automatic unlock by default', () => {
    render(
      <EncryptionSection
        value={{ ...emptyWizardEncryption(), enabled: true }}
        onChange={jest.fn()}
      />
    );
    expect(screen.getByLabelText('Unlock automatically on this device')).toBeEnabled();
  });
});
