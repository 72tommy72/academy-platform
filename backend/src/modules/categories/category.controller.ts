import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { CategoryService } from './category.service';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto';
import { Audit } from '../audit/audit.decorator';

@ApiTags('Categories')
@Controller('categories')
export class CategoryController {
  constructor(private readonly categoryService: CategoryService) {}

  /** All categories (alphabetical) with their number of published courses */
  @Public()
  @Get()
  findAll(@CurrentUser() user?: AuthUser) {
    return this.categoryService.findAll(user);
  }

  /** One category */
  @Public()
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.categoryService.findOne(id);
  }

  /** [Admin] Create a category */
  @Roles(Role.ADMIN)
  @Audit('category.created', {
    target: 'category',
    targetId: 'response',
    body: ['name'],
  })
  @Post()
  create(@Body() body: CreateCategoryDto) {
    return this.categoryService.create(body);
  }

  /** [Admin] Update a category */
  @Roles(Role.ADMIN)
  @Audit('category.updated', { target: 'category', body: ['name'] })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCategoryDto,
  ) {
    return this.categoryService.update(id, body);
  }

  /** [Admin] Delete a category (its courses keep existing without a category) */
  @Roles(Role.ADMIN)
  @Audit('category.deleted', { target: 'category' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.categoryService.delete(id);
  }
}
