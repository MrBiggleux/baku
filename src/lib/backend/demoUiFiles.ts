/*
 * Contents of `/demo/contoso-ui`, the Angular back-office attached to Contoso.Shop in the demo
 * (issue #38: a front-end folder next to the API solution, as with Rider's "Attach Existing
 * Folder"). Fictitious names only; loaded with demoFiles.ts.
 */

const PACKAGE_JSON = `{
  "name": "contoso-ui",
  "version": "0.3.0",
  "private": true,
  "scripts": {
    "start": "ng serve --proxy-config proxy.conf.json",
    "build": "ng build",
    "test": "ng test",
    "lint": "ng lint"
  },
  "dependencies": {
    "@angular/common": "^21.0.0",
    "@angular/core": "^21.0.0",
    "@angular/router": "^21.0.0",
    "rxjs": "~7.8.0"
  },
  "devDependencies": {
    "@angular/build": "^21.0.3",
    "@angular/cli": "^21.0.3",
    "jsdom": "^27.1.0",
    "typescript": "~5.9.2",
    "vitest": "^4.0.8"
  }
}
`;

const README_MD = `# Contoso back-office

Angular front-end of the Contoso.Shop API: products, stock and orders for the shop team.

\`\`\`bash
npm install
npm start   # http://localhost:4200, /api proxied to the API (https://localhost:7043)
\`\`\`

Routes: [src/app/app.routes.ts](src/app/app.routes.ts); the API is the Contoso.Shop solution.
`;

const PROXY_CONF_JSON = `{
  "/api": {
    "target": "https://localhost:7043",
    "secure": false
  }
}
`;

const TSCONFIG_JSON = `{
  "compileOnSave": false,
  "compilerOptions": {
    "outDir": "./dist/out-tsc",
    "strict": true,
    "noImplicitOverride": true,
    "target": "ES2022",
    "module": "ES2022",
    "moduleResolution": "bundler",
    "experimentalDecorators": true
  },
  "angularCompilerOptions": {
    "strictTemplates": true
  }
}
`;

const MAIN_TS = `import { bootstrapApplication } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { AppComponent } from './app/app.component';
import { routes } from './app/app.routes';

bootstrapApplication(AppComponent, {
  providers: [provideRouter(routes), provideHttpClient()],
}).catch((error) => console.error(error));
`;

const INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Contoso back-office</title>
    <base href="/" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <contoso-root></contoso-root>
  </body>
</html>
`;

const STYLES_SCSS = `@use 'sass:color';

$brand: #0f6cbd;

:root {
  --brand: #{$brand};
  --brand-soft: #{color.adjust($brand, $lightness: 45%)};
}

body {
  margin: 0;
  font-family: system-ui, sans-serif;
}
`;

const APP_COMPONENT_TS = `import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'contoso-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent {
  readonly title = 'Contoso back-office';
}
`;

const APP_COMPONENT_HTML = `<header class="bar">
  <h1>{{ title }}</h1>
  <nav>
    <a routerLink="/products" routerLinkActive="active">Products</a>
    <a routerLink="/orders" routerLinkActive="active">Orders</a>
  </nav>
</header>
<main>
  <router-outlet />
</main>
`;

const APP_COMPONENT_SCSS = `.bar {
  display: flex;
  align-items: center;
  gap: 24px;
  padding: 0 24px;
  background: var(--brand);
  color: white;

  a {
    color: inherit;
    opacity: 0.8;

    &.active {
      opacity: 1;
      font-weight: 600;
    }
  }
}
`;

const APP_ROUTES_TS = `import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'products' },
  {
    path: 'products',
    loadComponent: () =>
      import('./products/product-list.component').then((m) => m.ProductListComponent),
  },
];
`;

const PRODUCT_TS = `/** A product as served by \`GET /api/products\` (Contoso.Shop.Api, ProductsController). */
export interface Product {
  id: string;
  name: string;
  price: number;
  stock: number;
}
`;

const PRODUCTS_SERVICE_TS = `import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { Product } from './product';

@Injectable({ providedIn: 'root' })
export class ProductsService {
  private readonly http = inject(HttpClient);
  private readonly url = \`\${environment.apiUrl}/products\`;

  list(): Observable<Product[]> {
    return this.http.get<Product[]>(this.url);
  }

  updateStock(id: string, stock: number): Observable<void> {
    return this.http.patch<void>(\`\${this.url}/\${id}\`, { stock });
  }
}
`;

const PRODUCT_LIST_COMPONENT_TS = `import { CurrencyPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Product } from './product';
import { ProductsService } from './products.service';

/** Products of the shop, with their stock (low stock highlighted). */
@Component({
  selector: 'contoso-product-list',
  imports: [CurrencyPipe],
  templateUrl: './product-list.component.html',
  styleUrl: './product-list.component.scss',
})
export class ProductListComponent {
  private readonly products = inject(ProductsService);

  readonly items = toSignal(this.products.list(), { initialValue: [] as Product[] });
  readonly lowStock = signal(5);

  isLow(product: Product): boolean {
    return product.stock <= this.lowStock();
  }

  restock(product: Product): void {
    this.products.updateStock(product.id, product.stock + 20).subscribe();
  }
}
`;

const PRODUCT_LIST_COMPONENT_HTML = `<table class="products">
  <thead>
    <tr>
      <th>Product</th>
      <th>Price</th>
      <th>Stock</th>
      <th></th>
    </tr>
  </thead>
  <tbody>
    @for (product of items(); track product.id) {
      <tr [class.low]="isLow(product)">
        <td>{{ product.name }}</td>
        <td>{{ product.price | currency: 'EUR' }}</td>
        <td>{{ product.stock }}</td>
        <td><button type="button" (click)="restock(product)">Restock</button></td>
      </tr>
    } @empty {
      <tr>
        <td colspan="4">No products yet.</td>
      </tr>
    }
  </tbody>
</table>
`;

const PRODUCT_LIST_COMPONENT_SCSS = `.products {
  width: 100%;
  border-collapse: collapse;

  th,
  td {
    padding: 8px 12px;
    text-align: left;
  }

  tr.low td {
    background: var(--brand-soft);
    font-weight: 600;
  }
}
`;

const ENVIRONMENT_TS = `export const environment = {
  production: false,
  /** Proxied to Contoso.Shop.Api by proxy.conf.json. */
  apiUrl: '/api',
};
`;

const ANGULAR_JSON = `{
  "version": 1,
  "projects": {
    "contoso-ui": {
      "projectType": "application",
      "root": "",
      "sourceRoot": "src",
      "architect": {
        "build": {
          "builder": "@angular/build:application",
          "options": { "browser": "src/main.ts", "styles": ["src/styles.scss"] }
        },
        "serve": { "builder": "@angular/build:dev-server" },
        "test": { "builder": "@angular/build:unit-test" }
      }
    }
  }
}
`;

/** Vitest specs run by `ng test` (`@angular/build:unit-test`, issue #48), with its globals. */
const PRODUCTS_SERVICE_SPEC_TS = `import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ProductsService } from './products.service';

describe('ProductsService', () => {
  let service: ProductsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ProductsService);
    http = TestBed.inject(HttpTestingController);
  });

  it('lists the products', () => {
    service.list().subscribe((products) => expect(products).toHaveLength(1));
    http.expectOne('/api/products').flush([{ id: 'p1', name: 'Mug', price: 9.5, stock: 3 }]);
  });

  it('updates the stock', () => {
    service.updateStock('p1', 23).subscribe();
    const request = http.expectOne('/api/products/p1');
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ stock: 23 });
  });
});
`;

const PRODUCT_LIST_COMPONENT_SPEC_TS = `import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ProductListComponent } from './product-list.component';

describe('ProductListComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ProductListComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });

  describe('low stock', () => {
    it('highlights five items or fewer', () => {
      const list = TestBed.createComponent(ProductListComponent).componentInstance;
      expect(list.isLow({ id: 'p1', name: 'Mug', price: 9.5, stock: 5 })).toBe(true);
      expect(list.isLow({ id: 'p2', name: 'Tea', price: 4, stock: 6 })).toBe(false);
    });

    it.skip('follows the threshold of the settings', () => {
      // Waiting for the settings page.
    });
  });
});
`;

/** Paths of the attached demo front-end (demoData.ts lists them for the explorer). */
export const UI_CONTENTS: Record<string, string> = {
  '.gitignore': 'node_modules/\ndist/\n.angular/\n',
  'README.md': README_MD,
  'angular.json': ANGULAR_JSON,
  'package.json': PACKAGE_JSON,
  'proxy.conf.json': PROXY_CONF_JSON,
  'tsconfig.json': TSCONFIG_JSON,
  'src/main.ts': MAIN_TS,
  'src/index.html': INDEX_HTML,
  'src/styles.scss': STYLES_SCSS,
  'src/environments/environment.ts': ENVIRONMENT_TS,
  'src/app/app.component.ts': APP_COMPONENT_TS,
  'src/app/app.component.html': APP_COMPONENT_HTML,
  'src/app/app.component.scss': APP_COMPONENT_SCSS,
  'src/app/app.routes.ts': APP_ROUTES_TS,
  'src/app/products/product.ts': PRODUCT_TS,
  'src/app/products/products.service.ts': PRODUCTS_SERVICE_TS,
  'src/app/products/products.service.spec.ts': PRODUCTS_SERVICE_SPEC_TS,
  'src/app/products/product-list.component.ts': PRODUCT_LIST_COMPONENT_TS,
  'src/app/products/product-list.component.spec.ts': PRODUCT_LIST_COMPONENT_SPEC_TS,
  'src/app/products/product-list.component.html': PRODUCT_LIST_COMPONENT_HTML,
  'src/app/products/product-list.component.scss': PRODUCT_LIST_COMPONENT_SCSS,
  'node_modules/.package-lock.json': '{\n  "name": "contoso-ui",\n  "lockfileVersion": 3\n}\n',
};
