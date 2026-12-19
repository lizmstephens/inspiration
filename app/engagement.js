// Older cached notebooks may still import this module. No activity is sent.
export function count(){}
export function identify(){}
export function exclusion(){return 'Counter retired'}
export function setCounting(){}
export async function report(){throw Error('This report has been retired. Reload the dashboard.')}
