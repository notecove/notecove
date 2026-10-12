import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { EncryptionSection } from '../EncryptionSection';
import { emptyWizardEncryption } from '../types';
import { ENCRYPTION_SCOPE_NOTICE } from '../../../src/components/Settings/encryption-scope-notice';

describe('EncryptionSection', () => {
  it('shows no notice while encryption is off', () => {
    render(<EncryptionSection value={emptyWizardEncryption()} onChange={jest.fn()} />);
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('says the local database and caches are not encrypted once encryption is on', () => {
    render(
      <EncryptionSection
        value={{ ...emptyWizardEncryption(), enabled: true }}
        onChange={jest.fn()}
      />
    );
    expect(screen.getByRole('note')).toHaveTextContent(ENCRYPTION_SCOPE_NOTICE);
  });
});
