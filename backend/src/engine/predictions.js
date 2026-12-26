export const buckets = ["0-5", "6-10", "11+"];

export function scorePrediction(bucket, runs) {
    const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
    const distance = Math.abs(buckets.indexOf(bucket) - actual);
    return [10, 3, 0][distance];
}
