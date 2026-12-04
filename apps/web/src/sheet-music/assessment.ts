export class PracticeAssessment {
  correct = 0;
  wrong = 0;
  missed = 0;
  completed = 0;
  skipped = 0;

  skip(remaining: number): void {
    if (remaining <= 0) return;
    this.missed += remaining;
    this.skipped++;
  }

  describe(): string {
    const attempts = this.correct + this.wrong + this.missed;
    if (!attempts) return 'No playable notes assessed.';
    const accuracy = Math.round(100 * this.correct / attempts);
    return 'Note accuracy ' + accuracy + '% · ' + this.correct + ' correct · ' + this.wrong + ' wrong · ' +
      this.missed + ' missed · ' + this.completed + ' positions completed · ' + this.skipped + ' skipped';
  }
}
