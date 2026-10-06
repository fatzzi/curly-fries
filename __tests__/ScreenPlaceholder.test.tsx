import { render, screen } from '@testing-library/react-native';

import { ScreenPlaceholder } from '@/components/ScreenPlaceholder';

describe('ScreenPlaceholder', () => {
  it('renders title and subtitle', async () => {
    await render(<ScreenPlaceholder title="Home" subtitle="Hello there" />);
    expect(screen.getByRole('header')).toHaveTextContent('Home');
    expect(screen.getByText('Hello there')).toBeTruthy();
  });
});
