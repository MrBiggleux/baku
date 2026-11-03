/*
 * Test files of the demo workspaces (issue #45), next to the existing OrderTests.cs and
 * SinkTests.fs: a second xUnit class of Contoso.Shop.Tests (with a skipped test) and the Jasmine
 * specs of the Angular front-end (Karma). Loaded with demoFiles.ts; fictitious names only.
 */

export const PRODUCT_TESTS_CS = `using Contoso.Shop.Domain.Products;
using Xunit;

namespace Contoso.Shop.Tests.Products;

public class ProductTests
{
    [Fact]
    public void Price_cannot_be_negative() =>
        Assert.Throws<ArgumentOutOfRangeException>(() => new Product("SKU-1", "Mug", -1m));

    [Fact]
    public void Rename_keeps_the_sku()
    {
        var product = new Product("SKU-1", "Mug", 9.90m);
        product.Rename("Large mug");
        Assert.Equal("SKU-1", product.Sku);
    }

    [Fact(Skip = "Waiting for the catalogue API")]
    public void Imports_the_catalogue()
    {
    }
}
`;

export const ORDERS_SERVICE_SPEC_TS = `import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { OrdersService } from './orders.service';

describe('OrdersService', () => {
  let service: OrdersService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(OrdersService);
    http = TestBed.inject(HttpTestingController);
  });

  it('lists the placed orders', () => {
    service.list().subscribe((orders) => expect(orders.length).toBe(1));
    http.expectOne((r) => r.url === '/api/orders').flush([
      { id: '1', status: 'Placed', total: 21.8, createdAt: '2026-10-30' },
      { id: '2', status: 'Draft', total: 4.9, createdAt: '2026-10-31' },
    ]);
  });

  it('sends the page size', () => {
    service.list(2, 50).subscribe();
    const request = http.expectOne((r) => r.url === '/api/orders');
    expect(request.request.params.get('pageSize')).toBe('50');
  });

  describe('cancel', () => {
    it('posts to the order', () => {
      service.cancel('A/1').subscribe();
      http.expectOne('/api/orders/A%2F1/cancel').flush(null);
    });

    xit('retries when offline', () => {});
  });
});
`;
