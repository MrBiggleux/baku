{{#if angularVersion >= 17}}
<ul>
  @for (item of data.items(); track item.id) {
    <li>\{{ item.label }}</li>
  } @empty {
    <li>Nothing yet.</li>
  }
</ul>
{{else}}
<ul>
  <li *ngFor="let item of {{#if signals}}data.items(){{else}}data.items$ | async{{/if}}">\{{ item.label }}</li>
</ul>
{{/if}}
