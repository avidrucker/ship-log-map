// Proves .jsx components can be rendered in unit tests (Jest + Vitest).
import { render, screen } from '@testing-library/react';
import ErrorDisplay from './ErrorDisplay.jsx';

test('renders a JSX component', () => {
  render(<ErrorDisplay error="Boom happened" onClearError={() => {}} />);
  expect(screen.getByText(/Boom happened/)).toBeInTheDocument();
});
