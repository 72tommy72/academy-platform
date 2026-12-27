import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Bundle } from '../bundles/entities/bundle.entity';
import { CategoryModule } from '../categories/category.module';
import { Category } from '../categories/entities/category.entity';
import { CourseModule } from '../courses/course.module';
import { Course } from '../courses/entities/course.entity';
import { FeaturedCourse } from './entities/featured-course.entity';
import { HomeBanner } from './entities/home-banner.entity';
import { HomeController } from './home.controller';
import { HomeService } from './home.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      HomeBanner,
      FeaturedCourse,
      Course,
      Bundle,
      Category,
    ]),
    CourseModule,
    CategoryModule,
  ],
  controllers: [HomeController],
  providers: [HomeService],
})
export class HomeModule {}
