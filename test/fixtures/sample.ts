const label: string = 'hi';

// Awaiting a non-thenable: only reported when type information is available.
export const readLabel = async (): Promise<string> => {
  await 1;

  return label;
};
